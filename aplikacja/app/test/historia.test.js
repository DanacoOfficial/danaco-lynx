// Test zapisu historii do arkusza CSV BEZ Electrona.
// Uruchomienie:  node app/test/historia.test.js
// Plik ma sie otwierac w arkuszu bez kreatora importu: separator srednik,
// UTF-8 z BOM, cudzyslow podwojony, wiersze CRLF.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-historia-'));
const historia = require('../historia');
historia.inicjuj(katalog);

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

historia.dodaj('https://danaco-lex.pl/akty', 'Akty prawne');
historia.dodaj('https://danaco-group.pl/', 'Danaco "Group" — strona');

test('naglowek CSV ma trzy kolumny po sredniku', () => {
  const wiersz = historia.csv().split('\r\n')[0];
  assert.equal(wiersz.replace('﻿', ''), '"Czas";"Tytul";"Adres"');
});

test('plik zaczyna sie od BOM', () => {
  assert.ok(historia.csv().startsWith('﻿'));
});

test('cudzyslow w tytule jest podwojony', () => {
  assert.ok(historia.csv().includes('Danaco ""Group"" — strona'));
});

test('kazdy wpis to osobny wiersz CRLF', () => {
  const wiersze = historia.csv().trim().split('\r\n');
  assert.equal(wiersze.length, 3, wiersze.join(' | '));
});

test('filtr frazy zawęża zapis', () => {
  const wiersze = historia.csv({ fraza: 'lex' }).trim().split('\r\n');
  assert.equal(wiersze.length, 2);
  assert.ok(wiersze[1].includes('danaco-lex.pl'));
});

test('czas zapisany jest w ISO 8601', () => {
  const pole = historia.csv({ fraza: 'lex' }).trim().split('\r\n')[1].split(';')[0];
  assert.match(pole, /^"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
});

console.log('historia.test.js: ' + zaliczone + ' sprawdzen OK');
