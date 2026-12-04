// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - zasoby http na stronie podanej po https. Klodka wyprowadzala
// stan z samego schematu adresu, wiec taka strona wygladala na bezpieczna.

'use strict';

const zasoby = new Map();

const TYPY_AKTYWNE = new Set(['script', 'stylesheet', 'xhr', 'subFrame']);

// onBeforeRequest zajmuje tarcza prywatnosci - stad onResponseStarted.
function podepnijSesje(sesja) {
  sesja.webRequest.onResponseStarted({ urls: ['http://*/*'] }, (szczegoly) => {
    if (szczegoly.resourceType === 'mainFrame') return;
    const id = szczegoly.webContentsId;
    if (typeof id !== 'number') return;
    let host = '';
    try { host = new URL(szczegoly.url).hostname; } catch { return; }

    const wpis = zasoby.get(id) || { aktywne: new Set(), bierne: new Set() };
    if (TYPY_AKTYWNE.has(szczegoly.resourceType)) wpis.aktywne.add(host);
    else wpis.bierne.add(host);
    zasoby.set(id, wpis);
  });
}

function wyczysc(idWebContents) {
  zasoby.delete(idWebContents);
}

function stan(idWebContents) {
  const wpis = zasoby.get(idWebContents);
  if (!wpis) return 'brak';
  if (wpis.aktywne.size) return 'aktywna';
  if (wpis.bierne.size) return 'bierna';
  return 'brak';
}

function hosty(idWebContents) {
  const wpis = zasoby.get(idWebContents);
  if (!wpis) return { aktywne: [], bierne: [] };
  return { aktywne: [...wpis.aktywne], bierne: [...wpis.bierne] };
}

module.exports = { podepnijSesje, wyczysc, stan, hosty };
