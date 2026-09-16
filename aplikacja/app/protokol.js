// =============================================================================
// Danaco Lynx - wewnetrzny schemat lynx:// (proces glowny)
// Serwuje strony wewnetrzne (start, ostrzezenie certyfikatu) z ui/strony/.
// BEZPIECZENSTWO: biala lista stron + sanityzacja nazwy hosta; brak dostepu
// do dowolnych sciezek systemu plikow.
// =============================================================================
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
};

/** Rejestracja uprzywilejowanego schematu - wywolac PRZED app.ready. */
function zarejestrujSchemat() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'lynx', privileges: { standard: true, secure: true, supportFetchAPI: false } },
  ]);
}

/** Rejestracja obslugi - wywolac PO app.ready. */
function zarejestrujObsluge(katalogStron) {
  protocol.handle('lynx', (zadanie) => {
    let host = '';
    try {
      host = new URL(zadanie.url).hostname.toLowerCase();
    } catch {
      host = '';
    }
    // Sanityzacja: wylacznie znane nazwy z bialej listy (bez sciezek, bez "..").
    const plik = Object.prototype.hasOwnProperty.call(STRONY, host) ? STRONY[host] : null;
    if (!plik) {
      return new Response('<h1>404 - nieznana strona lynx://</h1>', {
        status: 404,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    const pelnaSciezka = path.join(katalogStron, plik);
    return new Response(fs.readFileSync(pelnaSciezka), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        // BEZPIECZENSTWO: sztywna polityka CSP dla stron wewnetrznych.
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'unsafe-inline'",
      },
    });
  });
}

module.exports = { zarejestrujSchemat, zarejestrujObsluge };
