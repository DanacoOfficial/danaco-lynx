// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - konta uzytkownika (profile lokalne).
// Konto to osobny katalog danych: wlasne zakladki, historia, notatki, hasla
// i personalizacja (barwy, wstazka narzedzi, kafle pulpitu). Przelaczenie
// konta przelacza katalog, z ktorego czytaja moduly - patrz main.js.
'use strict';

const path = require('node:path');
const { Magazyn, nowyId } = require('./magazyn');
const { dziennik } = require('./dziennik');

const dz = dziennik('konta');

/** Barwy akcentu do wyboru przy zakladaniu konta. */
const BARWY = ['#C9A24B', '#3B6FB0', '#2E9E6A', '#C0453F', '#8A6D2E', '#5C6F98'];

/**
 * Barwy poszczegolnych elementow powloki, ktore konto moze nadpisac.
 * Klucz -> zmienna CSS w powloce. Spis jest zamknięty: strona konta nie moze
 * wstrzyknac dowolnej zmiennej do arkusza.
 */
const BARWY_ELEMENTOW = {
  tlo: '--dn-tlo',
  powierzchnia: '--dn-powierzchnia',
  panel: '--dn-panel',
  tekst: '--dn-tekst',
  obrys: '--dn-obrys',
  pasek: '--dn-powierzchnia-2',
};

/** Czy wartosc jest barwa w zapisie #rgb albo #rrggbb. */
function czyBarwa(wartosc) {
  return typeof wartosc === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(wartosc.trim());
}

/** Odsiewa barwy elementow: tylko znane klucze i poprawne wartosci. */
function _barwyElementow(zrodlo) {
  const wynik = {};
  for (const [klucz, wartosc] of Object.entries(zrodlo || {})) {
    if (!Object.prototype.hasOwnProperty.call(BARWY_ELEMENTOW, klucz)) continue;
    if (wartosc === '' || wartosc === null) { wynik[klucz] = ''; continue; }
    if (czyBarwa(wartosc)) wynik[klucz] = String(wartosc).trim().toLowerCase();
  }
  return wynik;
}

/** Odsiewa ustawienia kart konta: tylko znane klucze i trzy dozwolone wartosci. */
function _karty(zrodlo) {
  const wynik = {};
  for (const klucz of ['pionowo', 'uspianie']) {
    if (!zrodlo || !(klucz in zrodlo)) continue;
    const w = String(zrodlo[klucz] || '');
    if (w === '' || w === 'tak' || w === 'nie') wynik[klucz] = w;
  }
  return wynik;
}

/** Domyslna personalizacja nowego konta. */
function domyslnaPersonalizacja() {
  return {
    barwaAkcentu: BARWY[0],
    motyw: '',              // pusty = ustawienie globalne
    // Barwy poszczegolnych elementow powloki; pusty ciag = barwa z motywu.
    barwy: { tlo: '', powierzchnia: '', panel: '', tekst: '', obrys: '', pasek: '' },
    wstazka: {              // ktore przyciski widac w pasku narzedzi
      czytnik: true, gwiazdka: true, znajdz: true, podzial: true, zrzut: true,
      notatki: true, pobierania: true, tarcza: true, ai: true,
    },
    // Zarzadzanie kartami per konto: pusty ciag = ustawienie globalne.
    karty: { pionowo: '', uspianie: '' },   // '' | 'tak' | 'nie'
    pulpit: {
      kafle: [],            // wlasne skroty: {nazwa, adres}
      widzety: { pogoda: true, poczta: true, kalendarz: true, youtube: true, lex: true,
        notatki: true, aplikacje: true, uslugi: true },
      miasto: 'Warszawa',
      poczta: 'https://mail.danaco-core.pl',
      // Wlasne zrodlo JSON z liczba nieprzeczytanych: {"nieprzeczytane": 7}.
      // Puste = kafel skrzynki bez odpytywania czegokolwiek.
      zrodloPoczty: '',
      // Wlasne zrodlo JSON z najblizszymi wydarzeniami: {"wydarzenia": [...]}.
      // Puste = kafel kalendarza sie nie pokazuje.
      zrodloKalendarza: '',
    },
  };
}

const magazyn = new Magazyn('konta.json', { pozycje: [], aktywne: '' });
let katalogBazowy = null;

function inicjuj(katalogUserData) {
  katalogBazowy = katalogUserData;
  magazyn.inicjuj(katalogUserData);
  if (!magazyn.dane.pozycje.length) {
    // Pierwsze uruchomienie: konto domyslne wskazuje na dotychczasowy katalog
    // profilu, zeby zakladki i historia sprzed wprowadzenia kont nie zniknely.
    magazyn.dane.pozycje.push({
      id: 'domyslne',
      nazwa: 'Konto główne',
      barwa: BARWY[0],
      utworzono: 0,
      personalizacja: domyslnaPersonalizacja(),
    });
    magazyn.dane.aktywne = 'domyslne';
    magazyn.utrwal();
  }
  if (!magazyn.dane.pozycje.some((k) => k.id === magazyn.dane.aktywne)) {
    magazyn.dane.aktywne = magazyn.dane.pozycje[0].id;
    magazyn.utrwal();
  }
}

/** Katalog danych konta: domyslne konto zostaje w korzeniu profilu. */
function katalogKonta(id) {
  const klucz = String(id || magazyn.dane.aktywne || 'domyslne');
  if (!katalogBazowy) return null;
  return klucz === 'domyslne' ? katalogBazowy : path.join(katalogBazowy, 'konta', klucz);
}

function lista() {
  return magazyn.dane.pozycje.map((k) => ({
    id: k.id,
    nazwa: k.nazwa,
    barwa: k.barwa,
    aktywne: k.id === magazyn.dane.aktywne,
  }));
}

function aktywne() {
  const k = magazyn.dane.pozycje.find((x) => x.id === magazyn.dane.aktywne);
  if (!k) return null;
  return { ...k, personalizacja: { ...domyslnaPersonalizacja(), ...(k.personalizacja || {}) } };
}

/**
 * Pelny spis kont z personalizacja - do przeniesienia profilu na inna stacje.
 * Nie niesie zadnych sekretow: tokeny leza w plikach katalogu konta, nie tutaj.
 */
function spisZPersonalizacja() {
  return magazyn.dane.pozycje.map((k) => ({
    nazwa: k.nazwa,
    barwa: k.barwa,
    personalizacja: { ...domyslnaPersonalizacja(), ...(k.personalizacja || {}) },
  }));
}

/** Konto po nazwie (bez rozrozniania wielkosci liter) albo null. */
function poNazwie(nazwa) {
  const czysta = String(nazwa || '').trim().toLowerCase();
  const k = magazyn.dane.pozycje.find((x) => x.nazwa.toLowerCase() === czysta);
  return k ? { id: k.id, nazwa: k.nazwa, barwa: k.barwa } : null;
}

function dodaj(nazwa, barwa) {
  const czysta = String(nazwa || '').trim().slice(0, 40);
  if (!czysta) return { ok: false, blad: 'Konto musi mieć nazwę.' };
  if (magazyn.dane.pozycje.some((k) => k.nazwa.toLowerCase() === czysta.toLowerCase())) {
    return { ok: false, blad: 'Konto o tej nazwie już istnieje.' };
  }
  const id = nowyId();
  magazyn.dane.pozycje.push({
    id,
    nazwa: czysta,
    barwa: BARWY.includes(barwa) ? barwa : BARWY[magazyn.dane.pozycje.length % BARWY.length],
    utworzono: 0,
    personalizacja: domyslnaPersonalizacja(),
  });
  magazyn.utrwal();
  dz.informacja('nowe konto', czysta);
  return { ok: true, id };
}

function zmien(id, czesc) {
  const k = magazyn.dane.pozycje.find((x) => x.id === id);
  if (!k) return { ok: false, blad: 'Nie ma takiego konta.' };
  if (typeof czesc.nazwa === 'string' && czesc.nazwa.trim()) k.nazwa = czesc.nazwa.trim().slice(0, 40);
  if (typeof czesc.barwa === 'string' && BARWY.includes(czesc.barwa)) k.barwa = czesc.barwa;
  if (czesc.personalizacja && typeof czesc.personalizacja === 'object') {
    const teraz = { ...domyslnaPersonalizacja(), ...(k.personalizacja || {}) };
    k.personalizacja = {
      ...teraz,
      ...czesc.personalizacja,
      wstazka: { ...teraz.wstazka, ...(czesc.personalizacja.wstazka || {}) },
      barwy: { ...teraz.barwy, ..._barwyElementow(czesc.personalizacja.barwy) },
      karty: { ...teraz.karty, ..._karty(czesc.personalizacja.karty) },
      pulpit: {
        ...teraz.pulpit,
        ...(czesc.personalizacja.pulpit || {}),
        widzety: { ...teraz.pulpit.widzety, ...((czesc.personalizacja.pulpit || {}).widzety || {}) },
      },
    };
  }
  magazyn.utrwal();
  return { ok: true, konto: aktywne() };
}

function usun(id) {
  if (id === 'domyslne') return { ok: false, blad: 'Konta głównego nie można usunąć.' };
  const przed = magazyn.dane.pozycje.length;
  magazyn.dane.pozycje = magazyn.dane.pozycje.filter((k) => k.id !== id);
  if (magazyn.dane.pozycje.length === przed) return { ok: false, blad: 'Nie ma takiego konta.' };
  if (magazyn.dane.aktywne === id) magazyn.dane.aktywne = magazyn.dane.pozycje[0].id;
  magazyn.utrwal();
  // Katalog danych zostaje na dysku - kasowanie cudzych zakladek przez pomylke
  // w jednym klikiniciu byloby nie do odkrecenia.
  return { ok: true, aktywne: magazyn.dane.aktywne };
}

/** Ustawia konto aktywne; wlasciwe przeladowanie danych robi main.js. */
function przelacz(id) {
  if (!magazyn.dane.pozycje.some((k) => k.id === id)) return { ok: false, blad: 'Nie ma takiego konta.' };
  magazyn.dane.aktywne = id;
  magazyn.utrwal();
  dz.informacja('przelaczono konto', id);
  return { ok: true, id, katalog: katalogKonta(id) };
}

module.exports = { inicjuj, lista, aktywne, dodaj, zmien, usun, przelacz, katalogKonta,
  spisZPersonalizacja, poNazwie,
  BARWY, BARWY_ELEMENTOW };
