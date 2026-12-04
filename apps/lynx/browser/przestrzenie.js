// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - przestrzenie robocze (proces glowny).
// Przestrzen = nazwany zestaw kart. Sluzy do przelaczania kontekstu pracy
// (sprawa, klient, projekt) bez gubienia otwartych stron.
// Osobno przechowywana jest sesja ostatniego zamkniecia - do przywrocenia po starcie.
'use strict';

const { Magazyn, nowyId } = require('./magazyn');

const magazyn = new Magazyn('przestrzenie.json',
  { przestrzenie: [], ostatniaSesja: null, poprzedniaSesja: null });

function inicjuj(katalogUserData) { magazyn.inicjuj(katalogUserData); }

function lista() {
  return magazyn.dane.przestrzenie.map((p) => ({
    id: p.id,
    nazwa: p.nazwa,
    opis: p.opis,
    liczbaKart: Array.isArray(p.karty) ? p.karty.length : 0,
    zmieniona: p.zmieniona,
  }));
}

function pobierz(id) {
  return magazyn.dane.przestrzenie.find((p) => p.id === id) || null;
}

/** Zapisuje zestaw kart jako nowa przestrzen albo nadpisuje istniejaca. */
function zapisz(nazwa, karty, opcje) {
  const o = opcje || {};
  const pozycje = Array.isArray(karty) ? karty : [];
  if (o.id) {
    const istniejaca = pobierz(o.id);
    if (istniejaca) {
      istniejaca.nazwa = String(nazwa || istniejaca.nazwa).slice(0, 80);
      istniejaca.karty = pozycje;
      istniejaca.zmieniona = new Date().toISOString();
      if (typeof o.opis === 'string') istniejaca.opis = o.opis.slice(0, 200);
      magazyn.utrwal();
      return istniejaca;
    }
  }
  const przestrzen = {
    id: nowyId(),
    nazwa: String(nazwa || 'Przestrzen').slice(0, 80),
    opis: String(o.opis || '').slice(0, 200),
    karty: pozycje,
    zmieniona: new Date().toISOString(),
  };
  magazyn.dane.przestrzenie.push(przestrzen);
  magazyn.utrwal();
  return przestrzen;
}

function usun(id) {
  const przed = magazyn.dane.przestrzenie.length;
  magazyn.dane.przestrzenie = magazyn.dane.przestrzenie.filter((p) => p.id !== id);
  if (magazyn.dane.przestrzenie.length === przed) return false;
  magazyn.utrwal();
  return true;
}

/** Zapisuje sesje ostatniego zamkniecia (przywracanie kart po starcie). */
function zapiszOstatniaSesje(karty) {
  magazyn.dane.ostatniaSesja = {
    karty: Array.isArray(karty) ? karty : [],
    czas: new Date().toISOString(),
  };
  magazyn.utrwal();
}

function ostatniaSesja() { return magazyn.dane.ostatniaSesja; }

/**
 * Odklada sesje poprzedniego uruchomienia, zanim biezaca ja nadpisze. Bez tego
 * "przywroc poprzednia sesje" przywracaloby to, co juz jest otwarte.
 */
function odlozPoprzedniaSesje() {
  const byla = magazyn.dane.ostatniaSesja;
  if (byla && Array.isArray(byla.karty) && byla.karty.length) {
    magazyn.dane.poprzedniaSesja = byla;
    magazyn.utrwal();
  }
  return magazyn.dane.poprzedniaSesja || null;
}

function poprzedniaSesja() { return magazyn.dane.poprzedniaSesja || null; }

module.exports = { inicjuj, lista, pobierz, zapisz, usun, zapiszOstatniaSesje,
  ostatniaSesja, odlozPoprzedniaSesje, poprzedniaSesja };
