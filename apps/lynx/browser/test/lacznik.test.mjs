// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// =============================================================================
// Test logiki lacznika rdzenia BEZ GUI (atrapa mostu IPC).
// Uruchomienie:  node app/test/lacznik.test.mjs
// Sprawdza: kolejkowanie offline, oproznianie po online, przekazywanie zdarzen.
// =============================================================================
import assert from 'node:assert/strict';
import { LacznikRdzen } from '../ui/eadmin/lacznik.js';

/** Atrapa mostu window.lynx.eadmin. */
function atrapaMostu() {
  const most = {
    _handler: null,
    online: false,
    wyslane: [],
    async polecenie(tekst, katalog) { this.wyslane.push({ tekst, katalog }); return this.online; },
    async stop() { return true; },
    async stan() { return true; },
    async historia() { return true; },
    async stanPolaczenia() { return { stan: 'rozlaczony', adres: null }; },
    naZdarzenie(fn) { this._handler = fn; },
    emituj(zdarzenie) { if (this._handler) this._handler(zdarzenie); },
  };
  return most;
}

let zaliczone = 0;
function ok(opis) { console.log('  OK ' + opis); zaliczone++; }

// --- 1. Kolejkowanie w stanie offline ----------------------------------------
{
  const most = atrapaMostu();
  const l = new LacznikRdzen(most);
  await l.start();

  let kolejkaOstatnia = -1;
  l.addEventListener('kolejka', (z) => { kolejkaOstatnia = z.detail.rozmiar; });

  const w1 = await l.wyslij('polecenie A');
  assert.equal(w1, 'w-kolejce', 'offline -> w-kolejce');
  assert.equal(l.kolejka.length, 1);
  assert.equal(kolejkaOstatnia, 1);
  assert.equal(most.wyslane.length, 0, 'nic nie poszlo do rdzenia offline');
  ok('offline: polecenie trafia do kolejki');
}

// --- 2. Oproznianie kolejki po przejsciu online (FIFO) -----------------------
{
  const most = atrapaMostu();
  const l = new LacznikRdzen(most);
  await l.start();
  await l.wyslij('A');
  await l.wyslij('B');
  assert.equal(l.kolejka.length, 2);

  const zKolejki = [];
  l.addEventListener('wyslano-z-kolejki', (z) => zKolejki.push(z.detail.tekst));

  most.online = true;
  most.emituj({ typ: 'polaczenie', stan: 'online', adres: 'ws://127.0.0.1:8790' });
  await new Promise((r) => setTimeout(r, 10)); // pozwol dokonczyc async flush

  assert.equal(l.kolejka.length, 0, 'kolejka oprozniona');
  assert.deepEqual(most.wyslane.map((w) => w.tekst), ['A', 'B'], 'kolejnosc FIFO');
  assert.deepEqual(zKolejki, ['A', 'B']);
  ok('online: kolejka oprozniana w kolejnosci FIFO');
}

// --- 3. Wysylka wprost, gdy online -------------------------------------------
{
  const most = atrapaMostu();
  const l = new LacznikRdzen(most);
  await l.start();
  most.online = true;
  most.emituj({ typ: 'polaczenie', stan: 'online' });

  const w = await l.wyslij('natychmiast');
  assert.equal(w, 'wyslano');
  assert.equal(l.kolejka.length, 0);
  assert.equal(most.wyslane[0].tekst, 'natychmiast');
  ok('online: polecenie idzie wprost do rdzenia');
}

// --- 4. Przekazywanie zdarzen strumienia (delta/wynik) -----------------------
{
  const most = atrapaMostu();
  const l = new LacznikRdzen(most);
  await l.start();

  const delty = [];
  l.addEventListener('delta', (z) => delty.push(z.detail.tekst));
  let wynik = null;
  l.addEventListener('wynik', (z) => { wynik = z.detail; });

  most.emituj({ typ: 'start', id_biegu: 'b1' });
  most.emituj({ typ: 'delta', id_biegu: 'b1', tekst: 'Czesc' });
  most.emituj({ typ: 'delta', id_biegu: 'b1', tekst: ' swiat' });
  most.emituj({ typ: 'wynik', id_biegu: 'b1', ok: true, tekst: 'Czesc swiat', czas_s: 1.2 });

  assert.deepEqual(delty, ['Czesc', ' swiat']);
  assert.equal(wynik.tekst, 'Czesc swiat');
  ok('strumien: delta i wynik sa re-emitowane');
}

// --- 5. Zmiana stanu polaczenia ----------------------------------------------
{
  const most = atrapaMostu();
  const l = new LacznikRdzen(most);
  await l.start();
  const stany = [];
  l.addEventListener('stan', (z) => stany.push(z.detail.stan));
  most.emituj({ typ: 'polaczenie', stan: 'laczenie' });
  most.emituj({ typ: 'polaczenie', stan: 'online' });
  most.emituj({ typ: 'polaczenie', stan: 'offline' });
  assert.deepEqual(stany, ['laczenie', 'online', 'offline']);
  ok('stan: przejscia polaczenia sa emitowane');
}

console.log('\nWSZYSTKIE TESTY ZALICZONE: ' + zaliczone);
