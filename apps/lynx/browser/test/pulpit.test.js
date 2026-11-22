// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test skladania danych widzetow pulpitu BEZ siegania do sieci.
// Uruchomienie:  node app/test/pulpit.test.js
// Zrodla sa obce: prognoza i skrzynka moga podac braki, zle typy albo adres
// w innym schemacie - kafel ma to przezyc, a nie wysypac strone startowa.
'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');

const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = { net: { request: () => ({ on() {}, end() {} }) } };

const pulpit = require('../pulpit');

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

const PROGNOZA = {
  hourly: {
    time: ['2026-09-17T10:00', '2026-09-17T11:00', '2026-09-17T12:00',
      '2026-09-17T13:00', '2026-09-17T14:00', '2026-09-17T15:00'],
    temperature_2m: [14, 15, 'brak', 17, 18, 19],
    weather_code: [0, 3, 3, 61, 61, 0],
  },
};

test('prognoza zaczyna sie od godziny po pomiarze', () => {
  const g = pulpit.godzinyZPrognozy(PROGNOZA, '2026-09-17T10:00');
  assert.equal(g[0].godzina, '11:00');
  assert.equal(g[0].temperatura, 15);
});

test('pozycja bez liczby jest pomijana', () => {
  const g = pulpit.godzinyZPrognozy(PROGNOZA, '2026-09-17T10:00');
  assert.ok(!g.some((p) => p.godzina === '12:00'));
});

test('prognoza ma najwyzej cztery godziny', () => {
  assert.ok(pulpit.godzinyZPrognozy(PROGNOZA, '2026-09-17T10:00').length <= 4);
});

test('kod pogody zamienia sie na opis', () => {
  const g = pulpit.godzinyZPrognozy(PROGNOZA, '2026-09-17T10:00');
  assert.equal(g.find((p) => p.godzina === '13:00').opis, 'słaby deszcz');
});

test('brak danych godzinowych daje pusta liste, nie wyjatek', () => {
  assert.deepEqual(pulpit.godzinyZPrognozy({}, '2026-09-17T10:00'), []);
  assert.deepEqual(pulpit.godzinyZPrognozy(null, ''), []);
});

test('wiadomosci: adres spoza http(s) jest odsiewany', () => {
  const w = pulpit.wiadomosciZeZrodla({
    wiadomosci: [{ temat: 'A', adres: 'javascript:alert(1)' },
      { temat: 'B', url: 'https://mail.example/1' }],
  });
  assert.equal(w[0].adres, '');
  assert.equal(w[1].adres, 'https://mail.example/1');
});

test('wiadomosci: podglad bierze najwyzej piec pozycji', () => {
  const zrodlo = { messages: Array.from({ length: 9 }, (_, i) => ({ subject: 's' + i })) };
  assert.equal(pulpit.wiadomosciZeZrodla(zrodlo).length, 5);
});

test('kalendarz: pola sa przycinane, brak tytulu ma zastepnik', () => {
  const w = pulpit.wydarzeniaZeZrodla({
    wydarzenia: [{ kiedy: '2026-09-18 09:00', miejsce: 'Sala A' },
      { title: 'Rada', when: 'jutro', url: 'https://kal.example/1' }],
  });
  assert.equal(w[0].tytul, '(bez tytułu)');
  assert.equal(w[1].adres, 'https://kal.example/1');
});

test('kalendarz: adres spoza http(s) jest odsiewany', () => {
  const w = pulpit.wydarzeniaZeZrodla({ events: [{ title: 'X', url: 'file:///etc/passwd' }] });
  assert.equal(w[0].adres, '');
});

test('kalendarz: podglad bierze najwyzej piec wydarzen', () => {
  const zrodlo = { wydarzenia: Array.from({ length: 12 }, (_, i) => ({ tytul: 'w' + i })) };
  assert.equal(pulpit.wydarzeniaZeZrodla(zrodlo).length, 5);
});

console.log('pulpit.test.js: ' + zaliczone + ' sprawdzen OK');
