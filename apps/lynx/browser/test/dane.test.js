// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test przenosin profilu: plik danych ma nies konta z personalizacja,
// a import ma dolozyc je do biezacego profilu bez kasowania czegokolwiek.
// Uruchomienie:  node app/test/dane.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-dane-'));
// Katalog proby znika po biegu - inaczej po kazdym `npm test` zostaje
// w /tmp kolejny smiec (po dobie pracy bylo ich blisko trzysta).
process.on('exit', () => fs.rmSync(katalog, { recursive: true, force: true }));


const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = {
  app: { getPath: () => katalog },
  session: { fromPartition: () => ({ clearStorageData: async () => {} }) },
  net: { request: () => ({ on() {}, end() {} }) },
  safeStorage: { isEncryptionAvailable: () => false },
};

const dane = require('../dane');
const konta = require('../konta');
const zakladki = require('../zakladki');
konta.inicjuj(katalog);
zakladki.inicjuj(katalog);

let zaliczone = 0;
function test(nazwa, funkcja) {
  try {
    funkcja();
    zaliczone += 1;
    console.log('  OK   ' + nazwa);
  } catch (blad) {
    console.error('  BLAD ' + nazwa + ': ' + blad.message);
    process.exitCode = 1;
  }
}

const utworzone = konta.dodaj('Kancelaria', 'bursztyn');
konta.zmien(utworzone.id, {
  personalizacja: {
    pulpit: { miasto: 'Gdańsk', kafle: [{ nazwa: 'LEX', adres: 'https://danaco-lex.pl/' }] },
  },
});

const plik = path.join(katalog, 'przenosiny.json');
const zapis = dane.eksportuj(plik);

test('eksport konczy sie plikiem i liczy konta', () => {
  assert.equal(zapis.ok, true, JSON.stringify(zapis));
  assert.ok(zapis.podsumowanie.konta >= 1);
});

test('plik niesie personalizacje konta', () => {
  const tresc = JSON.parse(fs.readFileSync(plik, 'utf8'));
  const k = tresc.konta.find((x) => x.nazwa === 'Kancelaria');
  assert.equal(k.personalizacja.pulpit.miasto, 'Gdańsk');
  assert.equal(k.personalizacja.pulpit.kafle[0].adres, 'https://danaco-lex.pl/');
});

test('plik nie niesie zadnych tokenow', () => {
  const tresc = fs.readFileSync(plik, 'utf8');
  assert.ok(!/token/i.test(tresc), 'w pliku znalazl sie ciag "token"');
});

test('import przyjmuje plik i melduje konta', () => {
  const wynik = dane.importuj(plik);
  assert.equal(wynik.ok, true, JSON.stringify(wynik));
  assert.ok(wynik.dodane.konta >= 1);
  assert.ok(konta.poNazwie('Kancelaria'));
});

test('import wnosi personalizacje, nie tylko nazwe', () => {
  const spis = konta.spisZPersonalizacja();
  const k = spis.find((x) => x.nazwa === 'Kancelaria');
  assert.equal(k.personalizacja.pulpit.miasto, 'Gdańsk');
  assert.equal(k.personalizacja.pulpit.kafle.length, 1);
});

test('powtorny import nie mnozy kont', () => {
  const ile = konta.spisZPersonalizacja().filter((k) => k.nazwa === 'Kancelaria').length;
  dane.importuj(plik);
  assert.equal(konta.spisZPersonalizacja().filter((k) => k.nazwa === 'Kancelaria').length, ile);
});

console.log('dane.test.js: ' + zaliczone + ' sprawdzen OK');
