// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - grupy kart (proces glowny).
// Grupa = nazwa + barwa; karty wskazuja grupe swoim polem `grupa` (id grupy).
// Barwy pochodza z palety marki (tokens.css) - grupa nie wprowadza wlasnych.
'use strict';

const { Magazyn, nowyId } = require('./magazyn');

/** Paleta grup: nazwa robocza -> token barwy uzywany w powloce UI. */
const BARWY = {
  granat: 'var(--dn-granat-400)',
  zloto: 'var(--dn-zloto-500)',
  sukces: 'var(--dn-sukces)',
  ostrzezenie: 'var(--dn-ostrz)',
  blad: 'var(--dn-blad)',
  info: 'var(--dn-info)',
};

const magazyn = new Magazyn('grupy.json', { grupy: [] });

function inicjuj(katalogUserData) { magazyn.inicjuj(katalogUserData); }

function lista() { return magazyn.dane.grupy.slice(); }

/** Zaklada grupe; barwa spoza palety jest zastepowana pierwsza dostepna. */
function dodaj(nazwa, barwa) {
  const klucz = Object.prototype.hasOwnProperty.call(BARWY, barwa) ? barwa : 'granat';
  const grupa = {
    id: nowyId(),
    nazwa: String(nazwa || 'Grupa').slice(0, 60),
    barwa: klucz,
    zwinieta: false,
  };
  magazyn.dane.grupy.push(grupa);
  magazyn.utrwal();
  return grupa;
}

function zmien(id, czesc) {
  const grupa = magazyn.dane.grupy.find((g) => g.id === id);
  if (!grupa) return null;
  if (typeof czesc.nazwa === 'string') grupa.nazwa = czesc.nazwa.slice(0, 60);
  if (Object.prototype.hasOwnProperty.call(BARWY, czesc.barwa)) grupa.barwa = czesc.barwa;
  if (typeof czesc.zwinieta === 'boolean') grupa.zwinieta = czesc.zwinieta;
  magazyn.utrwal();
  return grupa;
}

function usun(id) {
  const przed = magazyn.dane.grupy.length;
  magazyn.dane.grupy = magazyn.dane.grupy.filter((g) => g.id !== id);
  if (magazyn.dane.grupy.length === przed) return false;
  magazyn.utrwal();
  return true;
}

module.exports = { inicjuj, lista, dodaj, zmien, usun, BARWY };
