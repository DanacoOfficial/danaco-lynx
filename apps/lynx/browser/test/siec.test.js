// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test przycinania naglowkow w podgladzie sieci BEZ Electrona.
// Uruchomienie:  node app/test/siec.test.js
// Bufor podgladu ma byc podgladem, nie archiwum: liczba naglowkow, dlugosc
// nazwy i wartosci sa ograniczone, a lista wartosci sklejana w jeden ciag.
'use strict';
const assert = require('node:assert/strict');
const siec = require('../siec');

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

test('liczba naglowkow jest ograniczona', () => {
  const duzo = {};
  for (let i = 0; i < 40; i += 1) duzo['naglowek-' + i] = 'wartosc';
  assert.equal(Object.keys(siec.skrocNaglowki(duzo)).length, siec.LIMIT_NAGLOWKOW);
});

test('dluga wartosc jest przycinana do 300 znakow', () => {
  const wynik = siec.skrocNaglowki({ 'x-test': 'a'.repeat(1000) });
  assert.equal(wynik['x-test'].length, 300);
});

test('lista wartosci sklejona w jeden ciag', () => {
  assert.equal(siec.skrocNaglowki({ lista: ['a', 'b'] }).lista, 'a, b');
});

test('brak naglowkow to pusty obiekt, nie wyjatek', () => {
  assert.deepEqual(siec.skrocNaglowki(null), {});
  assert.deepEqual(siec.skrocNaglowki(undefined), {});
});

console.log('\nsiec.test.js: ' + zaliczone + ' sprawdzenia OK');
