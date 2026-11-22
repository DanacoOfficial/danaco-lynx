// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test jezykow slownika pisowni BEZ Electrona.
// Uruchomienie:  node app/test/pisownia.test.js
// Electron domyslnie wlacza pisownie po angielsku i sam sciaga slownik
// z sieci - o jezykach (albo o wylaczeniu calosci) ma decydowac ustawienie.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ustawienia = require('../ustawienia');
const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-pisownia-'));
ustawienia.inicjuj(katalog);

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

test('domyslnie slownik jest polski', () => {
  assert.deepEqual(ustawienia.jezykiPisowni(), ['pl']);
});

test('wybor polski i angielski daje oba jezyki', () => {
  ustawienia.zapisz({ pisowniaJezyki: 'pl+en' });
  assert.deepEqual(ustawienia.jezykiPisowni(), ['pl', 'en-US']);
});

test('sam angielski to en-US', () => {
  ustawienia.zapisz({ pisowniaJezyki: 'en' });
  assert.deepEqual(ustawienia.jezykiPisowni(), ['en-US']);
});

test('wylaczona pisownia nie podaje zadnego jezyka', () => {
  ustawienia.zapisz({ pisowniaWlaczona: false });
  assert.deepEqual(ustawienia.jezykiPisowni(), []);
});

test('wartosc spoza spisu nie rusza ustawienia', () => {
  ustawienia.zapisz({ pisowniaWlaczona: true, pisowniaJezyki: 'pl' });
  ustawienia.zapisz({ pisowniaJezyki: 'klingonski' });
  assert.deepEqual(ustawienia.jezykiPisowni(), ['pl'],
    'zamkniety spis wartosci odsiewa bledny wybor, zostaje poprzedni');
});

fs.rmSync(katalog, { recursive: true, force: true });
console.log('\npisownia.test.js: ' + zaliczone + ' sprawdzen OK');
