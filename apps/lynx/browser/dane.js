// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - eksport i import danych przegladania.
// Sluzy przeniesieniu pracy na inny komputer: zakladki, notatki, lista do
// przeczytania, przestrzenie robocze, grupy kart i ustawienia wygladu.
// SWIADOMIE NIE OBEJMUJE hasel (szyfrowane kluczem systemowym tej stacji,
// przeniesienie i tak by ich nie odczytalo) ani tokenow dostepu.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { dziennik } = require('./dziennik');
const grupy = require('./grupy');
const konta = require('./konta');
const notatki = require('./notatki');
const przestrzenie = require('./przestrzenie');
const ustawienia = require('./ustawienia');
const zakladki = require('./zakladki');

const dz = dziennik('dane');

const WERSJA_PLIKU = 2;

/** Ustawienia, ktore wolno przeniesc - bez adresow rdzenia i bez tokenow. */
const USTAWIENIA_PRZENOSNE = [
  'wyszukiwarka', 'wyszukiwarkaKlucz', 'stronaStartowa', 'motyw',
  'gestoscInterfejsu', 'historiaWlaczona', 'paskaZakladek', 'tarczaWlaczona',
  'tylkoHttps', 'czyscPrzyZamknieciu', 'przywracajSesje', 'uspianieKart', 'uspianieMinuty',
  'jezykRozpoznawania', 'torDomyslny', 'aiKontekstDomyslnie',
];

/** Buduje obiekt do zapisu. Nie zawiera sekretow. */
function zbierz() {
  const wszystkie = ustawienia.pobierzWszystkie();
  const przenosne = {};
  for (const klucz of USTAWIENIA_PRZENOSNE) {
    if (klucz in wszystkie) przenosne[klucz] = wszystkie[klucz];
  }
  return {
    produkt: 'Danaco Lynx',
    wersjaPliku: WERSJA_PLIKU,
    utworzono: new Date().toISOString(),
    zakladki: zakladki.lista(),
    notatki: notatki.lista(''),
    doPrzeczytania: notatki.listaCzytania(),
    przestrzenie: przestrzenie.lista().map((p) => przestrzenie.pobierz(p.id)),
    grupy: grupy.lista(),
    konta: konta.spisZPersonalizacja(),
    ustawienia: przenosne,
  };
}

/**
 * Zapisuje dane do pliku JSON.
 * @param {string} sciezka pelna sciezka pliku docelowego
 */
function eksportuj(sciezka) {
  try {
    const dane = zbierz();
    fs.mkdirSync(path.dirname(sciezka), { recursive: true });
    fs.writeFileSync(sciezka, JSON.stringify(dane, null, 2), { encoding: 'utf8', mode: 0o600 });
    return {
      ok: true,
      sciezka,
      podsumowanie: {
        zakladki: dane.zakladki.length,
        notatki: dane.notatki.length,
        doPrzeczytania: dane.doPrzeczytania.length,
        przestrzenie: dane.przestrzenie.length,
        grupy: dane.grupy.length,
        konta: dane.konta.length,
      },
    };
  } catch (blad) {
    dz.ostrzezenie('eksport nieudany:', blad.message);
    return { ok: false, blad: blad.message };
  }
}

/**
 * Wczytuje dane z pliku i DOKLADA je do biezacych. Niczego nie nadpisuje ani
 * nie kasuje: zakladki i pozycje listy sa deduplikowane po adresie, notatki,
 * przestrzenie i grupy dopisywane jako nowe wpisy.
 */
function importuj(sciezka) {
  let dane;
  try {
    dane = JSON.parse(fs.readFileSync(sciezka, 'utf8'));
  } catch (blad) {
    return { ok: false, blad: 'Nie mozna odczytac pliku: ' + blad.message };
  }
  if (!dane || dane.produkt !== 'Danaco Lynx') {
    return { ok: false, blad: 'To nie jest plik danych Danaco Lynx.' };
  }
  if (Number(dane.wersjaPliku) > WERSJA_PLIKU) {
    return { ok: false, blad: 'Plik pochodzi z nowszego wydania przegladarki.' };
  }

  const dodane = { zakladki: 0, notatki: 0, doPrzeczytania: 0, przestrzenie: 0, grupy: 0, konta: 0 };

  for (const z of Array.isArray(dane.zakladki) ? dane.zakladki : []) {
    if (zakladki.dodaj(z.url, z.tytul)) dodane.zakladki += 1;
  }
  for (const n of Array.isArray(dane.notatki) ? dane.notatki : []) {
    notatki.dodaj({ tytul: n.tytul, tresc: n.tresc, url: n.url, etykiety: n.etykiety });
    dodane.notatki += 1;
  }
  for (const p of Array.isArray(dane.doPrzeczytania) ? dane.doPrzeczytania : []) {
    if (notatki.dodajDoCzytania(p.url, p.tytul)) dodane.doPrzeczytania += 1;
  }
  for (const p of Array.isArray(dane.przestrzenie) ? dane.przestrzenie : []) {
    if (!p || !Array.isArray(p.karty)) continue;
    przestrzenie.zapisz(p.nazwa, p.karty, { opis: p.opis });
    dodane.przestrzenie += 1;
  }
  for (const g of Array.isArray(dane.grupy) ? dane.grupy : []) {
    grupy.dodaj(g.nazwa, g.barwa);
    dodane.grupy += 1;
  }
  // Konta: istniejace dostaja personalizacje z pliku, brakujace sa zakladane.
  // Sesji Chromium ani hasel plik nie niesie - tworzy sie puste konto z wygladem.
  for (const k of Array.isArray(dane.konta) ? dane.konta : []) {
    if (!k || typeof k.nazwa !== 'string' || !k.nazwa.trim()) continue;
    const istnieje = konta.poNazwie(k.nazwa);
    const id = istnieje ? istnieje.id : (konta.dodaj(k.nazwa, k.barwa) || {}).id;
    if (!id) continue;
    if (k.personalizacja && typeof k.personalizacja === 'object') {
      konta.zmien(id, { personalizacja: k.personalizacja });
    }
    dodane.konta += 1;
  }

  if (dane.ustawienia && typeof dane.ustawienia === 'object') {
    const czesc = {};
    for (const klucz of USTAWIENIA_PRZENOSNE) {
      if (klucz in dane.ustawienia) czesc[klucz] = dane.ustawienia[klucz];
    }
    ustawienia.zapisz(czesc);
  }
  return { ok: true, dodane };
}

module.exports = { eksportuj, importuj, zbierz, USTAWIENIA_PRZENOSNE };
