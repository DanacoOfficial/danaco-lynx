// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - dziennik procesu glownego; poziom: LYNX_POZIOM_DZIENNIKA.
'use strict';

/** Poziomy od najcichszego. */
const POZIOMY = { cisza: 0, blad: 1, ostrzezenie: 2, informacja: 3 };

function _prog() {
  const z = String(process.env.LYNX_POZIOM_DZIENNIKA || '').toLowerCase();
  if (z && Object.prototype.hasOwnProperty.call(POZIOMY, z)) return POZIOMY[z];
  return POZIOMY.ostrzezenie;
}

function _pisz(poziom, strumien, modul, czesci) {
  if (POZIOMY[poziom] > _prog()) return;
  const stempel = new Date().toISOString().slice(11, 19);
  strumien.write('[' + stempel + '] [' + modul + '] ' + czesci.join(' ') + '\n');
}

/** Dziennik modulu. */
function dziennik(modul) {
  const nazwa = String(modul || 'lynx');
  return {
    informacja: (...czesci) => _pisz('informacja', process.stdout, nazwa, czesci),
    ostrzezenie: (...czesci) => _pisz('ostrzezenie', process.stderr, nazwa, czesci),
    blad: (...czesci) => _pisz('blad', process.stderr, nazwa, czesci),
  };
}

module.exports = { dziennik, POZIOMY };
