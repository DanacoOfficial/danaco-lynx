// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - spis danych witryn. Chromium potrafi je kasowac po origin,
// ale nie mowi, kto je trzyma; ten modul zbiera inwentarz do pokazania.
'use strict';

const { session } = require('electron');
const uprawnienia = require('./uprawnienia');
const { dziennik } = require('./dziennik');

const dz = dziennik('dane-witryn');

/** Ciasteczko bez `.` z przodu i bez portu - tak, jak widzi je uzytkownik. */
function _domena(ciastko) {
  return String(ciastko.domain || '').replace(/^\./, '').toLowerCase();
}

function _origin(domena, bezpieczne) {
  return (bezpieczne ? 'https://' : 'http://') + domena;
}

/**
 * Zwraca liste witryn trzymajacych dane, posortowana malejaco po liczbie
 * ciasteczek. Kazda pozycja niesie tez liczbe udzielonych uprawnien.
 */
async function spis() {
  let ciastka = [];
  try {
    ciastka = await session.defaultSession.cookies.get({});
  } catch (blad) {
    dz.ostrzezenie('nie odczytano ciasteczek:', blad.message);
    return [];
  }
  const wg = new Map();
  for (const c of ciastka) {
    const domena = _domena(c);
    if (!domena) continue;
    const poz = wg.get(domena) || { domena, ciasteczka: 0, trwale: 0, bezpieczne: false, wygasa: 0 };
    poz.ciasteczka += 1;
    if (c.session === false) poz.trwale += 1;
    if (c.secure) poz.bezpieczne = true;
    if (c.expirationDate && c.expirationDate > poz.wygasa) poz.wygasa = c.expirationDate;
    wg.set(domena, poz);
  }

  const zgody = new Map();
  try {
    for (const w of uprawnienia.lista()) {
      let host = '';
      try { host = new URL(w.origin).hostname.toLowerCase(); } catch { continue; }
      zgody.set(host, (zgody.get(host) || 0) + 1);
    }
  } catch (blad) {
    dz.ostrzezenie('nie odczytano uprawnien:', blad.message);
  }

  const wynik = [...wg.values()].map((poz) => ({
    ...poz,
    origin: _origin(poz.domena, poz.bezpieczne),
    uprawnienia: zgody.get(poz.domena) || 0,
  }));
  for (const [host, ile] of zgody) {
    if (!wg.has(host)) {
      wynik.push({
        domena: host, ciasteczka: 0, trwale: 0, bezpieczne: true, wygasa: 0,
        origin: _origin(host, true), uprawnienia: ile,
      });
    }
  }
  wynik.sort((a, b) => (b.ciasteczka - a.ciasteczka) || a.domena.localeCompare(b.domena));
  return wynik;
}

/** Kasuje dane jednej witryny: magazyny, ciasteczka obu schematow i zgody. */
async function wyczysc(domena) {
  const host = String(domena || '').replace(/^\./, '').toLowerCase();
  if (!host) return { ok: false, blad: 'Brak domeny.' };
  try {
    for (const origin of [_origin(host, true), _origin(host, false)]) {
      await session.defaultSession.clearStorageData({ origin });
      uprawnienia.usunDlaOrigin(origin);
    }
    const ciastka = await session.defaultSession.cookies.get({});
    for (const c of ciastka) {
      if (_domena(c) !== host) continue;
      const url = _origin(host, c.secure) + (c.path || '/');
      await session.defaultSession.cookies.remove(url, c.name).catch(() => {});
    }
    return { ok: true, domena: host };
  } catch (blad) {
    return { ok: false, blad: blad.message };
  }
}

module.exports = { spis, wyczysc };
