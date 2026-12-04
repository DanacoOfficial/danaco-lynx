// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test skladania notatki do pliku .md BEZ Electrona: dokument i nazwa pliku.
// Uruchomienie:  node app/test/notatki.test.js
// Plik ma trafic do pisma albo do repozytorium kancelarii, wiec naglowek musi
// byc krotki, a nazwa pliku - taka, ktora przezyje kazdy system plikow.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = { app: { getPath: () => os.tmpdir() } };

const notatki = require('../notatki');
const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-notatki-'));
notatki.inicjuj(katalog);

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

const pelna = notatki.dodaj({
  tytul: 'Wyrok SN — żółć',
  tresc: 'Teza wyroku.\nDruga linia.',
  url: 'https://danaco-lex.pl/wyrok/1',
  etykiety: ['lex', 'wycinek'],
});
const naga = notatki.dodaj({ tytul: '', tresc: '' });

test('dokument zaczyna sie naglowkiem z tytulem', () => {
  assert.ok(notatki.doMarkdown(pelna.id).tekst.startsWith('# Wyrok SN — żółć\n'));
});

test('dokument niesie zrodlo i etykiety', () => {
  const t = notatki.doMarkdown(pelna.id).tekst;
  assert.match(t, /Źródło: https:\/\/danaco-lex\.pl\/wyrok\/1/);
  assert.match(t, /Etykiety: lex, wycinek/);
});

test('tresc notatki zostaje bez zmian', () => {
  assert.match(notatki.doMarkdown(pelna.id).tekst, /Teza wyroku\.\nDruga linia\./);
});

test('notatka bez zrodla nie ma pustego wiersza zrodla', () => {
  assert.ok(!notatki.doMarkdown(naga.id).tekst.includes('Źródło:'));
});

test('nieznane id nie daje dokumentu', () => {
  assert.equal(notatki.doMarkdown('nie-ma-mnie'), null);
});

test('nazwa pliku zdejmuje znaki diakrytyczne', () => {
  assert.equal(notatki.nazwaPliku('Wyrok SN — żółć/ważne'), 'wyrok-sn-zolc-wazne.md');
});

test('pusty tytul daje nazwe zastepcza', () => {
  assert.equal(notatki.nazwaPliku(''), 'notatka.md');
  assert.equal(notatki.nazwaPliku('***'), 'notatka.md');
});

test('nazwa pliku jest przycinana', () => {
  assert.ok(notatki.nazwaPliku('a'.repeat(200)).length <= 63);
});

fs.rmSync(katalog, { recursive: true, force: true });
console.log('\nnotatki.test.js: ' + zaliczone + ' sprawdzen OK');
