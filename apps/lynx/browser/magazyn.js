// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - wspolny magazyn JSON: zapis atomowy, prawa 0600, odpornosc
// na uszkodzony plik. Swiadomie bez SQLite - zero zaleznosci natywnych.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('magazyn');

class Magazyn {
  constructor(nazwaPliku, domyslne) {
    this.nazwaPliku = nazwaPliku;
    this.domyslne = domyslne;
    this.sciezka = null;
    this.dane = JSON.parse(JSON.stringify(domyslne));
  }

  inicjuj(katalogUserData) {
    this.sciezka = path.join(katalogUserData, this.nazwaPliku);
    try {
      if (fs.existsSync(this.sciezka)) {
        this.dane = JSON.parse(fs.readFileSync(this.sciezka, 'utf8'));
      }
    } catch (blad) {
      dz.ostrzezenie('' + this.nazwaPliku + ' nieczytelny, uzywam domyslnych:', blad.message);
      this.dane = JSON.parse(JSON.stringify(this.domyslne));
    }
    return this.dane;
  }

  /** Atomowy zapis: tmp w tym samym katalogu + rename. */
  utrwal() {
    if (!this.sciezka) return;
    const tmp = this.sciezka + '.tmp';
    try {
      fs.mkdirSync(path.dirname(this.sciezka), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(this.dane, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.sciezka);
    } catch (blad) {
      dz.ostrzezenie('blad zapisu ' + this.nazwaPliku + ':', blad.message);
      try { fs.unlinkSync(tmp); } catch { /* plik tymczasowy moze nie istniec */ }
    }
  }
}

/** Losowy, krotki identyfikator wpisu. */
function nowyId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

module.exports = { Magazyn, nowyId };
