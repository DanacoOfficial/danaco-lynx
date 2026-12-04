// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - favikony. Powloka nie siega do sieci (CSP), wiec ikone
// sciaga proces glowny i podaje jako `data:` URI.
'use strict';

const { net } = require('electron');

const { dziennik } = require('./dziennik');

const dz = dziennik('favikony');

/** Powyzej tego rozmiaru to nie ikona. */
const LIMIT_BAJTOW = 200 * 1024;
/** Po tylu ms rezygnujemy. */
const LIMIT_CZASU_MS = 5000;
/** Ile hostow trzymamy w pamieci. */
const POJEMNOSC = 300;

/** host -> data: URI albo null. */
const pamiec = new Map();
/** Trwajace pobrania. */
const wToku = new Map();

function _host(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.host.toLowerCase() : null;
  } catch { return null; }
}

function _zapamietaj(host, wartosc) {
  if (pamiec.size >= POJEMNOSC) {
    const najstarszy = pamiec.keys().next().value;
    pamiec.delete(najstarszy);
  }
  pamiec.set(host, wartosc);
  return wartosc;
}

async function _sciagnij(adres) {
  const kontroler = new AbortController();
  const budzik = setTimeout(() => kontroler.abort(), LIMIT_CZASU_MS);
  try {
    const odpowiedz = await net.fetch(adres, { signal: kontroler.signal });
    if (!odpowiedz.ok) return null;
    const typ = (odpowiedz.headers.get('content-type') || '').split(';')[0].trim();
    if (!/^image\//.test(typ)) return null;
    const bufor = Buffer.from(await odpowiedz.arrayBuffer());
    if (!bufor.length || bufor.length > LIMIT_BAJTOW) return null;
    return 'data:' + typ + ';base64,' + bufor.toString('base64');
  } catch (blad) {
    dz.ostrzezenie('nie pobrano ikony', adres, '-', blad.message);
    return null;
  } finally {
    clearTimeout(budzik);
  }
}

/** Zwraca favikone jako `data:` URI albo null. */
async function pobierz(adres) {
  const host = _host(adres);
  if (!host) return null;
  if (pamiec.has(host)) return pamiec.get(host);
  if (wToku.has(host)) return wToku.get(host);

  const zadanie = _sciagnij(adres)
    .then((wynik) => _zapamietaj(host, wynik))
    .finally(() => wToku.delete(host));
  wToku.set(host, zadanie);
  return zadanie;
}

/**
 * Favikona dla ADRESU STRONY (nie ikony): najpierw pamiec podreczna hosta,
 * potem `/favicon.ico` w korzeniu witryny. Uzywa tego pasek zakladek, ktory
 * zna tylko adres strony.
 */
async function pobierzDlaStrony(adres) {
  const host = _host(adres);
  if (!host) return null;
  if (pamiec.has(host)) return pamiec.get(host);
  try {
    const u = new URL(adres);
    return await pobierz(u.origin + '/favicon.ico');
  } catch {
    return null;
  }
}

/** Czysci pamiec ikon. */
function wyczysc() { pamiec.clear(); }

module.exports = { pobierz, pobierzDlaStrony, wyczysc, LIMIT_BAJTOW };
