// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - uprawnienia stron. Zasada: domyslnie ODMOWA, zgoda zapada
// per pochodzenie i jest utrwalana.
'use strict';

const { Magazyn } = require('./magazyn');

/** Uprawnienia obslugiwane jawnie; reszta to odmowa. */
const ZNANE = {
  media: 'Kamera i mikrofon',
  geolocation: 'Polozenie',
  notifications: 'Powiadomienia',
  'clipboard-read': 'Odczyt schowka',
  'clipboard-sanitized-write': 'Zapis do schowka',
  midi: 'Urzadzenia MIDI',
  midiSysex: 'MIDI (komunikaty systemowe)',
  pointerLock: 'Przechwycenie kursora',
  fullscreen: 'Pelny ekran',
  openExternal: 'Otwieranie aplikacji zewnetrznych',
  'display-capture': 'Udostepnianie ekranu',
};

/** Uprawnienia niewymagajace decyzji uzytkownika. */
const BEZ_PYTANIA = new Set(['fullscreen']);

const magazyn = new Magazyn('uprawnienia.json', { zgody: {} });

/** Zapytania oczekujace na decyzje uzytkownika: klucz -> oddzwonienie. */
const oczekujace = new Map();
let powiadomUI = () => {};

function inicjuj(katalogUserData, funkcjaPowiadom) {
  magazyn.inicjuj(katalogUserData);
  if (typeof funkcjaPowiadom === 'function') powiadomUI = funkcjaPowiadom;
}

function _origin(url) {
  try { return new URL(url).origin; } catch { return null; }
}

function _klucz(origin, uprawnienie) { return origin + '|' + uprawnienie; }

/** Podpina obsluge do sesji: domyslna odmowa + pytanie do powloki UI. */
function podepnijSesje(sesja) {
  sesja.setPermissionRequestHandler((wc, uprawnienie, oddzwon, szczegoly) => {
    const origin = _origin((szczegoly && szczegoly.requestingUrl) || (wc && wc.getURL()));
    if (!origin) { oddzwon(false); return; }

    const zapisana = magazyn.dane.zgody[_klucz(origin, uprawnienie)];
    if (zapisana === 'zgoda') { oddzwon(true); return; }
    if (zapisana === 'odmowa') { oddzwon(false); return; }
    // Pelny ekran bez pytania: Chromium wymaga gestu, a powloka daje komunikat.
    if (BEZ_PYTANIA.has(uprawnienie)) { oddzwon(true); return; }

    // Brak decyzji: pytamy w powloce; do odpowiedzi uprawnienia nie ma.
    const klucz = _klucz(origin, uprawnienie);
    oczekujace.set(klucz, oddzwon);
    powiadomUI({
      klucz,
      origin,
      uprawnienie,
      etykieta: ZNANE[uprawnienie] || uprawnienie,
    });
  });

  // Sprawdzenie synchroniczne (np. navigator.permissions.query).
  sesja.setPermissionCheckHandler((_wc, uprawnienie, zrodlo) => {
    if (BEZ_PYTANIA.has(uprawnienie)) return true;
    const origin = _origin(zrodlo);
    if (!origin) return false;
    return magazyn.dane.zgody[_klucz(origin, uprawnienie)] === 'zgoda';
  });
}

/** Odpowiedz uzytkownika na oczekujace zapytanie. */
function rozstrzygnij(klucz, zgoda, zapamietaj) {
  const oddzwon = oczekujace.get(klucz);
  oczekujace.delete(klucz);
  if (zapamietaj) {
    magazyn.dane.zgody[klucz] = zgoda ? 'zgoda' : 'odmowa';
    magazyn.utrwal();
  }
  if (oddzwon) oddzwon(Boolean(zgoda));
  return true;
}

function lista() {
  return Object.entries(magazyn.dane.zgody).map(([klucz, decyzja]) => {
    const [origin, uprawnienie] = klucz.split('|');
    return { klucz, origin, uprawnienie, etykieta: ZNANE[uprawnienie] || uprawnienie, decyzja };
  }).sort((a, b) => a.origin.localeCompare(b.origin));
}

function ustaw(origin, uprawnienie, decyzja) {
  const klucz = _klucz(origin, uprawnienie);
  if (decyzja !== 'zgoda' && decyzja !== 'odmowa') {
    delete magazyn.dane.zgody[klucz];
  } else {
    magazyn.dane.zgody[klucz] = decyzja;
  }
  magazyn.utrwal();
  return true;
}

function usun(klucz) {
  if (!(klucz in magazyn.dane.zgody)) return false;
  delete magazyn.dane.zgody[klucz];
  magazyn.utrwal();
  return true;
}

/** Kasuje wszystkie zgody danego pochodzenia. */
function usunDlaOrigin(origin) {
  let ile = 0;
  for (const klucz of Object.keys(magazyn.dane.zgody)) {
    if (klucz.startsWith(origin + '|')) { delete magazyn.dane.zgody[klucz]; ile += 1; }
  }
  if (ile) magazyn.utrwal();
  return ile;
}

module.exports = { inicjuj, podepnijSesje, rozstrzygnij, lista, ustaw, usun, usunDlaOrigin, ZNANE };
