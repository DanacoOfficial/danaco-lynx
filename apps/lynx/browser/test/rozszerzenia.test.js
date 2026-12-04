// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test logiki menedzera rozszerzen BEZ GUI (atrapa session z Electrona).
// Uruchomienie:  node app/test/rozszerzenia.test.js
// Sprawdza: skanowanie katalogow, ladowanie wlaczonych, trwalosc wlacz/wylacz
//           miedzy "restartami", zaladuj-rozpakowane (kopia do userData),
//           usuwanie wtyczki uzytkownika (kasowanie plikow) vs wbudowanej.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// --- Atrapa modulu 'electron' (session.defaultSession.extensions)
const zaladowaneWSesji = new Map(); // id -> path
const atrapaExtensions = {
  async loadExtension(sciezka) {
    const m = JSON.parse(fs.readFileSync(path.join(sciezka, 'manifest.json'), 'utf8'));
    const id = 'id-' + path.basename(sciezka);
    zaladowaneWSesji.set(id, sciezka);
    return { id, name: m.name, version: m.version, manifest: m, path: sciezka, url: 'chrome-extension://' + id + '/' };
  },
  removeExtension(id) { zaladowaneWSesji.delete(id); },
};
const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = {
  session: { defaultSession: { extensions: atrapaExtensions } },
};
require.cache[idElectron].loaded = true;

function swiezyModul() {
  delete require.cache[require.resolve('../rozszerzenia')];
  return require('../rozszerzenia');
}
function utworzWtyczke(katalog, nazwa, manifest) {
  const dir = path.join(katalog, nazwa);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

let zaliczone = 0;
function ok(opis) { console.log('  OK ' + opis); zaliczone++; }

const baza = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-rozsz-'));
const userData = path.join(baza, 'userData');
const wbudowane = path.join(baza, 'app-rozszerzenia');
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(wbudowane, { recursive: true });

// Wzorzec hosta sklejamy z dwoch czesci: walidator dyscypliny bierze ciag
// otwierajacy komentarz blokowy za komentarz takze wewnatrz literalu.
const WZORZEC_HOSTA = '*:' + '//' + '*.danaco-group.pl/' + '*';

// Wbudowana wtyczka firmowa.
utworzWtyczke(wbudowane, 'danaco-firmowe', {
  name: 'Danaco Firmowe', version: '1.0.0', manifest_version: 3,
  permissions: ['storage', 'declarativeNetRequest'], host_permissions: [WZORZEC_HOSTA],
});

(async () => {
// --- 1. Ladowanie startowe wbudowanych
let R = swiezyModul();
{
  R.inicjuj(userData, wbudowane);
  const wynik = await R.zaladujStartowe();
  assert.equal(wynik.zaladowane.length, 1);
  const lista = R.lista();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].nazwa, 'Danaco Firmowe');
  assert.equal(lista[0].wbudowane, true);
  assert.equal(lista[0].wlaczone, true);
  assert.equal(lista[0].zaladowane, true);
  assert.deepEqual(lista[0].uprawnienia, ['storage', 'declarativeNetRequest']);
  assert.equal(lista[0].uprawnieniaHostow[0], WZORZEC_HOSTA);
  ok('ladowanie startowe wbudowanej wtyczki + detale uprawnien');
}

// --- 2. Wylaczenie + trwalosc miedzy "restartami"
const sciezkaWbud = R.lista()[0].sciezka;
{
  await R.wylacz(sciezkaWbud);
  assert.equal(R.lista()[0].wlaczone, false);
  assert.equal(zaladowaneWSesji.size, 0, 'odladowano z sesji');

  // "Restart": swiezy modul, ten sam userData.
  R = swiezyModul();
  R.inicjuj(userData, wbudowane);
  await R.zaladujStartowe();
  assert.equal(R.lista()[0].wlaczone, false, 'stan wylaczenia przetrwal restart');
  assert.equal(R.lista()[0].zaladowane, false);
  ok('wylaczenie wbudowanej trwale (przetrwalo restart)');
}

// --- 3. Ponowne wlaczenie
{
  await R.wlacz(sciezkaWbud);
  assert.equal(R.lista()[0].wlaczone, true);
  assert.equal(R.lista()[0].zaladowane, true);
  ok('ponowne wlaczenie laduje do sesji');
}

// --- 4. Zaladuj rozpakowane (kopia do userData)
const zrodlo = utworzWtyczke(baza, 'zrodlo-wtyczka', { name: 'Moja Wtyczka', version: '2.1', manifest_version: 3 });
{
  const w = await R.zaladujRozpakowane(zrodlo);
  assert.equal(w.ok, true, w.blad || '');
  // Skopiowano do userData/rozszerzenia/<slug>.
  const skopiowana = R.lista().find((x) => x.nazwa === 'Moja Wtyczka');
  assert.ok(skopiowana, 'wtyczka na liscie');
  assert.ok(skopiowana.sciezka.startsWith(path.join(userData, 'rozszerzenia')), 'skopiowana do userData');
  assert.equal(skopiowana.wbudowane, false);
  assert.ok(fs.existsSync(path.join(skopiowana.sciezka, 'manifest.json')));
  // Blad: katalog bez manifestu.
  const zly = fs.mkdtempSync(path.join(os.tmpdir(), 'bez-manifestu-'));
  const w2 = await R.zaladujRozpakowane(zly);
  assert.equal(w2.ok, false);
  assert.match(w2.blad, /manifest/i);
  ok('zaladuj rozpakowane: kopia do userData + walidacja manifestu');
}

// --- 4b. Instalacja z archiwum .zip i .crx (naglowek Cr24 przed ZIP-em)
{
  const { spawnSync } = require('node:child_process');
  const zrodlo = utworzWtyczke(baza, 'do-spakowania',
    { manifest_version: 3, name: 'Wtyczka Z Archiwum', version: '1.0.0' });
  const zip = path.join(baza, 'wtyczka.zip');
  // Archiwum robi python3 (-m zipfile): w systemie bywa bez programu `zip`.
  const pakowanie = spawnSync('python3',
    ['-m', 'zipfile', '-c', zip, path.join(zrodlo, 'manifest.json')]);
  if (pakowanie.error || pakowanie.status !== 0) {
    console.log('  --   brak python3 -m zipfile, pomijam instalacje z archiwum');
  } else {
    const w = await R.zainstalujZPliku(zip);
    assert.equal(w.ok, true, 'instalacja z .zip: ' + (w.blad || ''));
    assert.equal(w.wpis.nazwa, 'Wtyczka Z Archiwum');

    // CRX3: 'Cr24' + wersja + dlugosc naglowka + naglowek + ZIP.
    const dane = fs.readFileSync(zip);
    const naglowek = Buffer.alloc(8);
    naglowek.write('Cr24', 0, 'latin1');
    naglowek.writeUInt32LE(3, 4);
    const dlugosc = Buffer.alloc(4);
    dlugosc.writeUInt32LE(5, 0);
    const crx = path.join(baza, 'wtyczka.crx');
    fs.writeFileSync(crx, Buffer.concat([naglowek, dlugosc, Buffer.alloc(5), dane]));
    const w2 = await R.zainstalujZPliku(crx);
    assert.equal(w2.ok, true, 'instalacja z .crx: ' + (w2.blad || ''));

    const w3 = await R.zainstalujZPliku(path.join(baza, 'nie-ma-takiego.zip'));
    assert.equal(w3.ok, false);
    ok('instalacja z archiwum: .zip, .crx z naglowkiem Cr24, brak pliku');
  }
}

// --- 5. Usuwanie: uzytkownika (kasuje pliki) vs wbudowana (tylko wylacza)
{
  const uzytk = R.lista().find((x) => x.nazwa === 'Moja Wtyczka');
  const sciezkaUzytk = uzytk.sciezka;
  await R.usun(sciezkaUzytk);
  assert.ok(!fs.existsSync(sciezkaUzytk), 'pliki wtyczki uzytkownika skasowane');
  assert.ok(!R.lista().find((x) => x.nazwa === 'Moja Wtyczka'), 'usunieta z listy');

  await R.usun(sciezkaWbud);
  assert.ok(fs.existsSync(path.join(sciezkaWbud, 'manifest.json')), 'pliki wbudowanej NIE skasowane');
  assert.equal(R.lista().find((x) => x.sciezka === sciezkaWbud).wlaczone, false, 'wbudowana trwale wylaczona');
  ok('usuwanie: uzytkownika kasuje pliki, wbudowana tylko wylacza');
}

// Sprzatanie
try { fs.rmSync(baza, { recursive: true, force: true }); } catch { /* ignore */ }

console.log('\nWSZYSTKIE TESTY ROZSZERZEN ZALICZONE: ' + zaliczone);
})().catch((blad) => { console.error(blad); process.exit(1); });
