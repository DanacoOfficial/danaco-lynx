#!/usr/bin/env node
// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test wykrywania tresci mieszanej. Sesja Electrona jest atrapa: zapamietuje
// funkcje podpieta pod onResponseStarted i pozwala podac jej gotowe zdarzenie.
'use strict';

const assert = require('node:assert');
const mieszana = require('../mieszana-tresc');

let zaliczone = 0;
function sprawdz(nazwa, funkcja) {
  funkcja();
  zaliczone += 1;
  console.log('  OK ' + nazwa);
}

/** Atrapa sesji: przechwytuje nasluch i podaje zdarzenia wprost. */
function atrapaSesji() {
  const stan = { filtr: null, nasluch: null };
  const sesja = {
    webRequest: {
      onResponseStarted(filtr, nasluch) {
        stan.filtr = filtr;
        stan.nasluch = nasluch;
      },
    },
  };
  mieszana.podepnijSesje(sesja);
  return stan;
}

const sesja = atrapaSesji();
const zdarzenie = (url, resourceType, webContentsId) => sesja.nasluch({ url, resourceType, webContentsId });

sprawdz('nasluch pyta wylacznie o adresy http', () => {
  assert.deepStrictEqual(sesja.filtr.urls, ['http://*/*']);
});

sprawdz('karta bez zadan nie ma tresci mieszanej', () => {
  assert.strictEqual(mieszana.stan(1), 'brak');
  assert.deepStrictEqual(mieszana.hosty(1), { aktywne: [], bierne: [] });
});

sprawdz('dokument glowny po http to nie tresc mieszana', () => {
  zdarzenie('http://przyklad.pl/strona', 'mainFrame', 1);
  assert.strictEqual(mieszana.stan(1), 'brak');
});

sprawdz('obrazek po http daje tresc bierna', () => {
  zdarzenie('http://obrazki.przyklad.pl/logo.png', 'image', 2);
  assert.strictEqual(mieszana.stan(2), 'bierna');
  assert.deepStrictEqual(mieszana.hosty(2).bierne, ['obrazki.przyklad.pl']);
});

sprawdz('skrypt po http daje tresc aktywna', () => {
  zdarzenie('http://cdn.przyklad.pl/app.js', 'script', 3);
  assert.strictEqual(mieszana.stan(3), 'aktywna');
  assert.deepStrictEqual(mieszana.hosty(3).aktywne, ['cdn.przyklad.pl']);
});

sprawdz('tresc aktywna ma pierwszenstwo przed bierna', () => {
  zdarzenie('http://obrazki.przyklad.pl/tlo.png', 'image', 4);
  assert.strictEqual(mieszana.stan(4), 'bierna');
  zdarzenie('http://cdn.przyklad.pl/styl.css', 'stylesheet', 4);
  assert.strictEqual(mieszana.stan(4), 'aktywna');
});

sprawdz('ten sam host nie jest liczony dwa razy', () => {
  zdarzenie('http://cdn.przyklad.pl/a.js', 'script', 5);
  zdarzenie('http://cdn.przyklad.pl/b.js', 'script', 5);
  assert.deepStrictEqual(mieszana.hosty(5).aktywne, ['cdn.przyklad.pl']);
});

sprawdz('karty nie mieszaja sie ze soba', () => {
  zdarzenie('http://jeden.pl/a.js', 'script', 6);
  zdarzenie('http://dwa.pl/b.png', 'image', 7);
  assert.strictEqual(mieszana.stan(6), 'aktywna');
  assert.strictEqual(mieszana.stan(7), 'bierna');
});

sprawdz('nawigacja czysci zapis karty', () => {
  zdarzenie('http://cdn.przyklad.pl/app.js', 'script', 8);
  assert.strictEqual(mieszana.stan(8), 'aktywna');
  mieszana.wyczysc(8);
  assert.strictEqual(mieszana.stan(8), 'brak');
});

sprawdz('zdarzenie bez identyfikatora karty jest pomijane', () => {
  zdarzenie('http://cdn.przyklad.pl/app.js', 'script', undefined);
  assert.strictEqual(mieszana.stan(undefined), 'brak');
});

sprawdz('adres nie do rozebrania nie wywraca nasluchu', () => {
  zdarzenie('http://[niepoprawny', 'script', 9);
  assert.strictEqual(mieszana.stan(9), 'brak');
});

console.log('\nmieszana-tresc.test.js: ' + zaliczone + ' sprawdzen OK');
