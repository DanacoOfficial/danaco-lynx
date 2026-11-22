// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - spis uslug Grupy Danaco i ich dostepnosc.
// Strony wewnetrzne maja CSP bez polaczen wychodzacych, wiec sprawdzenie
// dostepnosci robi proces glowny i oddaje stronie gotowy wynik.
'use strict';

const { net } = require('electron');
const ustawienia = require('./ustawienia');

/** Limit oczekiwania na odpowiedz uslugi. */
const LIMIT_MS = 5000;

/** Staly spis uslug firmowych; adresy rdzeni biora sie z ustawien. */
const USLUGI = [
  { id: 'hub', nazwa: 'Danaco Hub', adres: 'https://hub.danaco-core.pl',
    opis: 'Panel operatora Danaco Core CRS' },
  { id: 'lex', nazwa: 'Danaco LEX', adres: 'https://danaco-lex.pl',
    opis: 'Baza aktów prawnych i asystent prawny' },
  { id: 'mail', nazwa: 'Danaco Mail', adres: 'https://mail.danaco-core.pl',
    opis: 'Poczta firmowa' },
  { id: 'grupa', nazwa: 'Grupa Danaco', adres: 'https://danaco-group.pl',
    opis: 'Witryna Grupy Danaco' },
];

function _sprawdzHttp(adres) {
  return new Promise((rozwiaz) => {
    let zakonczone = false;
    const koniec = (stan, szczegol) => {
      if (zakonczone) return;
      zakonczone = true;
      rozwiaz({ stan, szczegol });
    };
    const budzik = setTimeout(() => koniec('niedostepna', 'przekroczony czas'), LIMIT_MS);
    try {
      const zadanie = net.request({ method: 'GET', url: adres });
      zadanie.on('response', (odp) => {
        clearTimeout(budzik);
        odp.on('data', () => {});
        odp.on('end', () => {});
        // Przekierowanie na logowanie tez znaczy, ze usluga odpowiada.
        koniec(odp.statusCode < 500 ? 'dostepna' : 'niedostepna', 'HTTP ' + odp.statusCode);
      });
      zadanie.on('error', (blad) => { clearTimeout(budzik); koniec('niedostepna', blad.message); });
      zadanie.end();
    } catch (blad) {
      clearTimeout(budzik);
      koniec('niedostepna', blad.message);
    }
  });
}

/** Rdzenie WebSocket sprawdzamy po samym gniezdzie TCP. */
function _sprawdzGniazdo(adresWs) {
  return new Promise((rozwiaz) => {
    let host = '';
    let port = 0;
    try {
      const u = new URL(adresWs);
      host = u.hostname;
      port = Number(u.port) || (u.protocol === 'wss:' ? 443 : 80);
    } catch {
      rozwiaz({ stan: 'niedostepna', szczegol: 'zły adres' });
      return;
    }
    const gniazdo = require('node:net').connect({ host, port });
    const koniec = (stan, szczegol) => {
      gniazdo.destroy();
      rozwiaz({ stan, szczegol });
    };
    gniazdo.setTimeout(LIMIT_MS);
    gniazdo.on('connect', () => koniec('dostepna', host + ':' + port));
    gniazdo.on('timeout', () => koniec('niedostepna', 'przekroczony czas'));
    gniazdo.on('error', (blad) => koniec('niedostepna', blad.message));
  });
}

/** Spis uslug wraz z rdzeniami z ustawien - bez sprawdzania dostepnosci. */
function spis() {
  const pozycje = USLUGI.map((u) => ({ ...u, rodzaj: 'www' }));
  const aiUrl = ustawienia.pobierz('aiUrl');
  const rdzenUrl = ustawienia.pobierz('rdzenUrl');
  if (aiUrl) {
    pozycje.push({ id: 'ai', nazwa: 'Rdzeń Danaco AI', adres: aiUrl, rodzaj: 'ws',
      opis: 'Cztery tory kont dla panelu AI' });
  }
  if (rdzenUrl) {
    pozycje.push({ id: 'pilot', nazwa: 'Danaco Pilot', adres: rdzenUrl, rodzaj: 'ws',
      opis: 'Rdzeń e-Administratora (model M1)' });
  }
  return pozycje;
}

/** Spis ze stanem dostepnosci kazdej pozycji. */
async function stan() {
  const pozycje = spis();
  const wyniki = await Promise.all(pozycje.map((u) => (u.rodzaj === 'ws'
    ? _sprawdzGniazdo(u.adres)
    : _sprawdzHttp(u.adres))));
  return pozycje.map((u, i) => ({ ...u, ...wyniki[i] }));
}

module.exports = { spis, stan };
