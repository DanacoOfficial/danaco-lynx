// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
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
// Katalog proby znika po biegu - inaczej po kazdym `npm test` zostaje
// w /tmp kolejny smiec (po dobie pracy bylo ich blisko trzysta).
process.on('exit', () => fs.rmSync(katalog, { recursive: true, force: true }));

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

test('zakres dat obcina wpisy sprzed dnia poczatkowego', () => {
  const wszystkie = historia.lista({});
  const dzien = String(wszystkie[0].czas).slice(0, 10);
  assert.equal(historia.lista({ od: '2999-01-01' }).length, 0);
  assert.ok(historia.lista({ od: dzien }).length > 0);
});

test('zakres dat obcina wpisy po dniu koncowym', () => {
  assert.equal(historia.lista({ do: '1999-12-31' }).length, 0);
});

test('bledna data nie filtruje niczego', () => {
  assert.equal(historia.lista({ od: 'wczoraj', do: '17-09-2026' }).length,
    historia.lista({}).length);
});

console.log('historia.test.js: ' + zaliczone + ' sprawdzen OK');
