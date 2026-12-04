// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test menedzera pobieran BEZ GUI (atrapy DownloadItem i sesji Electrona).
// Uruchomienie:  node app/test/pobierania.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-pobierania-'));
const katalogPobran = path.join(katalog, 'Pobrane');
fs.mkdirSync(katalogPobran, { recursive: true });

// Atrapa 'electron' przez `Module._load` - test dziala bez Electrona.
const atrapaElectron = {
  app: { getPath: () => katalogPobran },
  shell: { showItemInFolder: () => {} },
};
const zaladuj = Module._load;
Module._load = function (nazwa, ...reszta) {
  if (nazwa === 'electron') return atrapaElectron;
  return zaladuj.call(this, nazwa, ...reszta);
};

/** Atrapa DownloadItem - tylko uzywane pola. */
function atrapaItem(nazwa, calkowite) {
  const sluchacze = new Map();
  return {
    _sciezka: '',
    odebrane: 0,
    pauza: false,
    getFilename: () => nazwa,
    getURL: () => 'http://przyklad.test/' + nazwa,
    getURLChain() { return [this.getURL()]; },
    getTotalBytes: () => calkowite,
    getReceivedBytes() { return this.odebrane; },
    getMimeType: () => 'application/octet-stream',
    getLastModifiedTime: () => '',
    getETag: () => '',
    getSavePath() { return this._sciezka; },
    setSavePath(s) { this._sciezka = s; },
    isPaused() { return this.pauza; },
    pause() { this.pauza = true; },
    resume() { this.pauza = false; },
    cancel() { this.wyemituj('done', 'cancelled'); },
    on(zd, fn) { (sluchacze.get(zd) || sluchacze.set(zd, []).get(zd)).push(fn); },
    once(zd, fn) { this.on(zd, fn); },
    wyemituj(zd, powod) { for (const fn of sluchacze.get(zd) || []) fn({}, powod); },
  };
}

/** Atrapa sesji - zapamietuje wybrana droge wznowienia. */
function atrapaSesji() {
  const s = {
    wywolania: [],
    _will: null,
    on(zd, fn) { if (zd === 'will-download') s._will = fn; },
    createInterruptedDownload(opcje) { s.wywolania.push(['przerwane', opcje]); },
    downloadURL(url) { s.wywolania.push(['odNowa', url]); },
  };
  return s;
}

function nowyMenedzer() {
  delete require.cache[require.resolve('../pobierania')];
  const m = require('../pobierania');
  m.inicjuj(katalog, () => {});
  const ses = atrapaSesji();
  m.podepnijSesje(ses);
  return { m, ses };
}

// --- 1. Sciezka zapisu ustawiana bez okna dialogowego ------------------------
let { m, ses } = nowyMenedzer();
const item = atrapaItem('paczka.bin', 30000000);
ses._will({}, item);
assert.equal(path.basename(item.getSavePath()), 'paczka.bin');
assert.ok(item.getSavePath().startsWith(katalog), item.getSavePath());
assert.ok(fs.existsSync(path.dirname(item.getSavePath())));
assert.equal(m.lista()[0].stan, 'w-toku');

// --- 2. Przerwanie: stan 'przerwane' i zapamietane przesuniecie --------------
item.odebrane = 4456448;
item.wyemituj('updated', 'progress');
item.odebrane = 0;                       // Chromium zeruje licznik przy zerwaniu
item.wyemituj('updated', 'interrupted');
let wpis = m.lista()[0];
assert.equal(wpis.stan, 'przerwane');
assert.equal(wpis.wznowienie.offset, 4456448, 'zerowy odczyt nie moze nadpisac');

// --- 3. Zapis przezywa restart, mimo ze 'done' nie przyszlo ------------------
const zapis = JSON.parse(fs.readFileSync(path.join(katalog, 'pobierania.json'), 'utf8'));
assert.equal(zapis.length, 1);
assert.equal(zapis[0].stan, 'przerwane');
assert.equal(zapis[0].wznowienie.offset, 4456448);

// --- 4. Po restarcie: brak pliku czesciowego -> pobranie od nowa -------------
({ m, ses } = nowyMenedzer());
assert.equal(m.lista()[0].stan, 'przerwane');
assert.equal(m.wznow(1), true);
assert.deepEqual(ses.wywolania[0], ['odNowa', 'http://przyklad.test/paczka.bin']);
assert.equal(m.lista().length, 0, 'wpis znika, wroci przez will-download');

// --- 5. Gdy plik czesciowy istnieje, idziemy prawdziwym wznowieniem ----------
({ m, ses } = nowyMenedzer());
fs.writeFileSync(zapis[0].wznowienie.sciezka, Buffer.alloc(16));
fs.writeFileSync(path.join(katalog, 'pobierania.json'), JSON.stringify(zapis));
({ m, ses } = nowyMenedzer());
assert.equal(m.wznow(1), true);
assert.equal(ses.wywolania[0][0], 'przerwane');
assert.equal(ses.wywolania[0][1].offset, 4456448);

// --- 6. 'cancelled' bez polecenia uzytkownika to tez przerwanie --------------
fs.writeFileSync(path.join(katalog, 'pobierania.json'), '[]');
({ m, ses } = nowyMenedzer());
const drugi = atrapaItem('druga.bin', 1000);
ses._will({}, drugi);
drugi.odebrane = 500;
drugi.wyemituj('updated', 'progress');
drugi.odebrane = 0;
drugi.wyemituj('done', 'cancelled');
assert.equal(m.lista()[0].stan, 'przerwane', 'zamkniecie programu to nie anulowanie');

// --- 7. Anulowanie przez uzytkownika zostaje anulowaniem --------------------
fs.writeFileSync(path.join(katalog, 'pobierania.json'), '[]');
({ m, ses } = nowyMenedzer());
const trzeci = atrapaItem('trzecia.bin', 1000);
ses._will({}, trzeci);
m.anuluj(1);
assert.equal(m.lista()[0].stan, 'anulowane');

// --- 8. Pobranie z karty prywatnej: widoczne w trakcie, bez sladu po koncu --
fs.writeFileSync(path.join(katalog, 'pobierania.json'), '[]');
({ m } = nowyMenedzer());
const sesPrywatna = atrapaSesji();
m.podepnijSesje(sesPrywatna, { prywatna: true });
const skryty = atrapaItem('prywatna.bin', 500);
sesPrywatna._will({}, skryty);
assert.equal(m.lista()[0].prywatne, true, 'wpis oznaczony jako prywatny');
skryty.wyemituj('done', 'completed');
assert.equal(m.lista().length, 0, 'po zakonczeniu nie ma wpisu w historii');
assert.equal(fs.readFileSync(path.join(katalog, 'pobierania.json'), 'utf8'), '[]',
  'plik historii nietkniety');

// --- Katalog pobran z ustawien i pytanie o miejsce zapisu -------------------
const ustawienia = require('../ustawienia');
const wlasny = path.join(katalog, 'Sprawy');
fs.mkdirSync(wlasny, { recursive: true });

ustawienia.zapisz({ katalogPobran: wlasny });
let stan = nowyMenedzer();
const doWlasnego = atrapaItem('pismo.pdf', 100);
stan.ses._will({}, doWlasnego);
assert.equal(path.dirname(doWlasnego.getSavePath()), wlasny,
  'wskazany katalog ma pierwszenstwo');

ustawienia.zapisz({ katalogPobran: path.join(katalog, 'nie-ma-mnie') });
stan = nowyMenedzer();
const doSystemowego = atrapaItem('pismo2.pdf', 100);
stan.ses._will({}, doSystemowego);
// Atrapa podaje ten sam katalog jako dom i jako katalog pobran, wiec modul
// schodzi do zapasowego `Downloads` - wazne jest to, ze wskazany katalog
// spoza dysku nie zostal uzyty.
assert.ok(doSystemowego.getSavePath().startsWith(katalogPobran),
  'katalog spoza dysku wraca do systemowego: ' + doSystemowego.getSavePath());

ustawienia.zapisz({ katalogPobran: '', pytajGdzieZapisac: true });
stan = nowyMenedzer();
const zPytaniem = atrapaItem('pismo3.pdf', 100);
stan.ses._will({}, zPytaniem);
assert.equal(zPytaniem.getSavePath(), '',
  'przy pytaniu o miejsce zapisu sciezki nie ustawiamy');
assert.equal(stan.m.lista()[0].stan, 'w-toku', 'pobranie i tak jest w menedzerze');
ustawienia.zapisz({ pytajGdzieZapisac: false });

fs.rmSync(katalog, { recursive: true, force: true });
console.log('pobierania.test.js: 12 sprawdzen OK');
