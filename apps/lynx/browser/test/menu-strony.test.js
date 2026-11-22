// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test menu podrecznego strony BEZ Electrona: atrapa Menu zbiera pozycje,
// zeby dalo sie sprawdzic, co operator dostaje pod prawym przyciskiem.
// Menu ma zalezec wylacznie od tego, w co kliknal - odsylacz, obraz,
// zaznaczenie - a pozycje zapisujace odsylacz maja siegac do modulow.
'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');

const pozycje = [];
class AtrapaMenu {
  constructor() { this.wlasne = []; }
  append(p) { this.wlasne.push(p.opcje); pozycje.push(p.opcje); }
  popup() { }
}
class AtrapaPozycja {
  constructor(opcje) { this.opcje = opcje; }
}

const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = {
  Menu: AtrapaMenu,
  MenuItem: AtrapaPozycja,
  clipboard: { writeText() {} },
  shell: { openExternal() {} },
  app: { getPath: () => '/var/tmp' },
};

const menuStrony = require('../menu-strony');
const zakladki = require('../zakladki');
const notatki = require('../notatki');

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

/** Atrapa tresci karty: podpina sluchacza i pozwala wywolac menu. */
function atrapaKarty() {
  let sluchacz = null;
  return {
    zamienione: [],
    doSlownika: [],
    replaceMisspelling(slowo) { this.zamienione.push(slowo); },
    session: { addWordToSpellCheckerDictionary: (s) => slownik.push(s) },
    on(_nazwa, f) { sluchacz = f; },
    getURL: () => 'https://przyklad.pl/strona',
    navigationHistory: { canGoBack: () => false, canGoForward: () => false },
    reload() {}, print() {}, inspectElement() {}, downloadURL() {},
    wywolaj(dane) { pozycje.length = 0; sluchacz({}, dane); return pozycje; },
  };
}

const slownik = [];
const meldunki = [];
const zleceniaAI = [];
const schowek = [];
require('electron').clipboard.writeText = (t) => schowek.push(t);
const akcje = {
  nowaKarta: () => 1,
  doAI: (fraza, _wc, tryb) => zleceniaAI.push([fraza, tryb]),
  powiadom: (t) => meldunki.push(t),
};

function etykiety(dane) {
  const wc = atrapaKarty();
  menuStrony.podepnij(wc, akcje);
  return wc.wywolaj(dane).map((o) => o.label).filter(Boolean);
}

function pozycjaPo(dane, etykieta) {
  const wc = atrapaKarty();
  menuStrony.podepnij(wc, akcje);
  return wc.wywolaj(dane).find((o) => o.label === etykieta);
}

const PUSTE = { selectionText: '', editFlags: {} };
const ODSYLACZ = { ...PUSTE, linkURL: 'https://przyklad.pl/akt', linkText: 'Akt prawny' };
const OBRAZ = { ...PUSTE, mediaType: 'image', srcURL: 'https://przyklad.pl/o.png' };

test('bez odsylacza nie ma pozycji odsylacza', () => {
  const e = etykiety(PUSTE);
  assert.ok(!e.includes('Dodaj odsyłacz do zakładek'));
  assert.ok(e.includes('Kopiuj adres strony'));
});

test('odsylacz daje zakladke i liste do przeczytania', () => {
  const e = etykiety(ODSYLACZ);
  assert.ok(e.includes('Dodaj odsyłacz do zakładek'));
  assert.ok(e.includes('Dodaj do listy do przeczytania'));
});

test('obraz daje kopiowanie obrazu rola copyImage', () => {
  const p = pozycjaPo(OBRAZ, 'Kopiuj obraz');
  assert.equal(p.role, 'copyImage');
});

test('zakladka odsylacza bierze tytul z tresci odsylacza', () => {
  const zapisane = [];
  const stare = zakladki.dodaj;
  zakladki.dodaj = (url, tytul) => { zapisane.push([url, tytul]); return true; };
  meldunki.length = 0;
  pozycjaPo(ODSYLACZ, 'Dodaj odsyłacz do zakładek').click();
  zakladki.dodaj = stare;
  assert.deepEqual(zapisane, [['https://przyklad.pl/akt', 'Akt prawny']]);
  assert.match(meldunki[0], /Dodano zakładkę/);
});

test('powtorna zakladka melduje, ze adres juz jest', () => {
  const stare = zakladki.dodaj;
  zakladki.dodaj = () => false;
  meldunki.length = 0;
  pozycjaPo(ODSYLACZ, 'Dodaj odsyłacz do zakładek').click();
  zakladki.dodaj = stare;
  assert.match(meldunki[0], /już w zakładkach/);
});

test('lista do przeczytania dostaje adres odsylacza', () => {
  const zapisane = [];
  const stare = notatki.dodajDoCzytania;
  notatki.dodajDoCzytania = (url, tytul) => { zapisane.push([url, tytul]); return { id: 'x' }; };
  meldunki.length = 0;
  pozycjaPo(ODSYLACZ, 'Dodaj do listy do przeczytania').click();
  notatki.dodajDoCzytania = stare;
  assert.deepEqual(zapisane, [['https://przyklad.pl/akt', 'Akt prawny']]);
  assert.match(meldunki[0], /do przeczytania/);
});

test('odsylacz bez tresci ma w tytule wlasny adres', () => {
  const zapisane = [];
  const stare = zakladki.dodaj;
  zakladki.dodaj = (url, tytul) => { zapisane.push(tytul); return true; };
  pozycjaPo({ ...PUSTE, linkURL: 'https://przyklad.pl/akt' }, 'Dodaj odsyłacz do zakładek').click();
  zakladki.dodaj = stare;
  assert.deepEqual(zapisane, ['https://przyklad.pl/akt']);
});

const ZAZNACZENIE = { ...PUSTE, selectionText: 'Wyrok SN z 2020 r.' };

test('zaznaczenie daje wyjasnienie i tlumaczenie w Danaco AI', () => {
  const e = etykiety(ZAZNACZENIE);
  assert.ok(e.includes('Wyjaśnij w Danaco AI'));
  assert.ok(e.includes('Przetłumacz na polski w Danaco AI'));
});

test('tlumaczenie idzie do panelu z trybem tlumacz', () => {
  zleceniaAI.length = 0;
  pozycjaPo(ZAZNACZENIE, 'Przetłumacz na polski w Danaco AI').click();
  assert.deepEqual(zleceniaAI, [['Wyrok SN z 2020 r.', 'tlumacz']]);
});

test('kopiowanie z odsylaczem sklada cytat i adres zrodla', () => {
  schowek.length = 0;
  pozycjaPo(ZAZNACZENIE, 'Kopiuj z odsyłaczem do źródła').click();
  assert.equal(schowek[0],
    '> Wyrok SN z 2020 r.\n\n— [https://przyklad.pl/strona](https://przyklad.pl/strona)');
});

const BLAD_PISOWNI = { ...PUSTE, isEditable: true, editFlags: {},
  misspelledWord: 'zazolc', dictionarySuggestions: ['zażółć', 'zazolić', 'zezowaty',
    'zazdrość', 'zaszczyt', 'zaszłość'] };

test('bledne slowo daje podpowiedzi na gorze menu', () => {
  const e = etykiety(BLAD_PISOWNI);
  assert.equal(e[0], 'zażółć');
  assert.ok(e.includes('Dodaj „zazolc" do słownika'));
});

test('podpowiedzi sa ograniczone do pieciu', () => {
  const e = etykiety(BLAD_PISOWNI);
  assert.equal(e.filter((x) => BLAD_PISOWNI.dictionarySuggestions.includes(x)).length, 5);
});

test('slowo bez podpowiedzi melduje ich brak', () => {
  const e = etykiety({ ...BLAD_PISOWNI, dictionarySuggestions: [] });
  assert.ok(e.includes('Brak podpowiedzi pisowni'));
});

test('pole bez bledu pisowni nie ma tych pozycji', () => {
  const e = etykiety({ ...PUSTE, isEditable: true, editFlags: {} });
  assert.ok(!e.some((x) => x.startsWith('Dodaj „')));
  assert.ok(e.includes('Wklej'));
});

test('dodanie do slownika idzie do sesji karty', () => {
  slownik.length = 0;
  pozycjaPo(BLAD_PISOWNI, 'Dodaj „zazolc" do słownika').click();
  assert.deepEqual(slownik, ['zazolc']);
});

console.log('\nmenu-strony.test.js: ' + zaliczone + ' sprawdzen OK');
