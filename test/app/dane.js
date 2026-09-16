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
const notatki = require('./notatki');
const przestrzenie = require('./przestrzenie');
const ustawienia = require('./ustawienia');
const zakladki = require('./zakladki');

const dz = dziennik('dane');

const WERSJA_PLIKU = 1;

/** Ustawienia, ktore wolno przeniesc - bez adresow rdzenia i bez tokenow. */
const USTAWIENIA_PRZENOSNE = [
  'wyszukiwarka', 'wyszukiwarkaKlucz', 'stronaStartowa', 'motyw',
  'gestoscInterfejsu', 'historiaWlaczona', 'paskaZakladek', 'tarczaWlaczona',
  'tylkoHttps', 'czyscPrzyZamknieciu', 'przywracajSesje', 'uspianieKart',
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

  const dodane = { zakladki: 0, notatki: 0, doPrzeczytania: 0, przestrzenie: 0, grupy: 0 };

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
