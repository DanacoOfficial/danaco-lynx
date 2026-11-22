// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - wewnetrzny schemat lynx:// (proces glowny).
// BEZPIECZENSTWO: biala lista stron i zasobow, zero sciezek z zewnatrz.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { protocol } = require('electron');

// Biala lista stron wewnetrznych: lynx://<nazwa> -> plik w ui/strony/.
const STRONY = {
  start: 'start.html',
  'ostrzezenie-cert': 'ostrzezenie-cert.html',
  historia: 'historia.html',
  zakladki: 'zakladki.html',
  pobierania: 'pobierania.html',
  certyfikaty: 'certyfikaty.html',
  ustawienia: 'ustawienia.html',
  rozszerzenia: 'rozszerzenia.html',
  hasla: 'hasla.html',
  czytnik: 'czytnik.html',
  notatki: 'notatki.html',
  zrzuty: 'zrzuty.html',
  przestrzenie: 'przestrzenie.html',
  uprawnienia: 'uprawnienia.html',
  tarcza: 'tarcza.html',
  skroty: 'skroty.html',
  informacje: 'informacje.html',
  'dane-witryn': 'dane-witryn.html',
  zadania: 'zadania.html',
  ai: 'ai.html',
  aplikacje: 'aplikacje.html',
  danaco: 'danaco.html',
  konta: 'konta.html',
};

// Biala lista zasobow wspoldzielonych: lynx://<dowolna-strona>/<zasob>.
const ZASOBY = {
  '/tokens.css': { plik: '../tokens.css', typ: 'text/css; charset=utf-8' },
  '/wspolny.css': { plik: 'wspolny.css', typ: 'text/css; charset=utf-8' },
};

// CSP stron wewnetrznych: skrypty i style wylacznie wlasne (inline w pliku
// albo z bialej listy zasobow), zero polaczen wychodzacych.
const CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; "
  + "img-src 'self' data:; script-src 'unsafe-inline'; font-src 'self'; "
  + "frame-ancestors 'none'";

/** Rejestracja uprzywilejowanego schematu - wywolac PRZED app.ready. */
function zarejestrujSchemat() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'lynx', privileges: { standard: true, secure: true, supportFetchAPI: false } },
  ]);
}

function _odpowiedz404() {
  return new Response('<h1>404 - nieznana strona lynx://</h1>', {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

/** Rejestracja obslugi - wywolac PO app.ready. */
function zarejestrujObsluge(katalogStron) {
  protocol.handle('lynx', (zadanie) => {
    let host = '';
    let sciezka = '/';
    try {
      const u = new URL(zadanie.url);
      host = u.hostname.toLowerCase();
      sciezka = u.pathname || '/';
    } catch {
      return _odpowiedz404();
    }

    // Zasob wspoldzielony (arkusz stylu, znak marki).
    if (Object.prototype.hasOwnProperty.call(ZASOBY, sciezka)) {
      const zasob = ZASOBY[sciezka];
      try {
        const pelna = path.join(katalogStron, zasob.plik);
        return new Response(fs.readFileSync(pelna), {
          headers: { 'content-type': zasob.typ, 'cache-control': 'no-store' },
        });
      } catch {
        return _odpowiedz404();
      }
    }

    // Sanityzacja: wylacznie znane nazwy z bialej listy (bez sciezek, bez "..").
    const plik = Object.prototype.hasOwnProperty.call(STRONY, host) ? STRONY[host] : null;
    if (!plik || (sciezka !== '/' && sciezka !== '')) return _odpowiedz404();

    try {
      return new Response(fs.readFileSync(path.join(katalogStron, plik)), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': CSP,
        },
      });
    } catch {
      return _odpowiedz404();
    }
  });
}

module.exports = { zarejestrujSchemat, zarejestrujObsluge, STRONY };
