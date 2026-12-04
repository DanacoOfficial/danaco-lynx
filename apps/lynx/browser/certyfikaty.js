// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - certyfikaty TLS: kazdy blad weryfikacji jest blokowany,
// a karta trafia na lynx://ostrzezenie-cert. Wyjatek zapada per host i jest
// utrwalany w userData. Import wlasnych CA opisuje dokumentacja/ARCHITEKTURA.md.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('certyfikaty');

let sciezkaPliku = null;
/** @type {Map<string, {dodano: string, blad: string, odcisk: string, wazneDo: string}>} */
let wyjatki = new Map();
// Wyjatki kart prywatnych zyja tylko do zamkniecia programu i nie sa zapisywane.
const wyjatkiUlotne = new Map();
// Ostatni zly certyfikat widziany dla hosta - stad bierzemy odcisk w chwili,
// gdy Operator akceptuje ryzyko (strona ostrzezenia odciskiem nie dysponuje).
const ostatnieZdarzenia = new Map();
/** Ile hostow trzymamy w pamieci zdarzen - inaczej rosnie bez konca. */
const LIMIT_ZDARZEN = 200;
/** Ile dni obowiazuje wyjatek - bezterminowy wyjatek to trwala dziura. */
const DNI_WAZNOSCI = 30;

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'wyjatki-certyfikatow.json');
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      wyjatki = new Map(Object.entries(dane));
      // Wpisy sprzed wersji z odciskiem i terminem sa niewazne - i tak nie
      // przepuscilyby zadnego polaczenia, a wisialyby na lynx://certyfikaty
      // jako wyjatki, ktore nie dzialaja. Zdejmujemy je od razu.
      let przestarzale = 0;
      for (const [host, w] of [...wyjatki]) {
        if (!w || !w.odcisk || !w.wazneDo) { wyjatki.delete(host); przestarzale += 1; }
      }
      if (przestarzale) {
        dz.informacja('zdjeto przestarzale wyjatki certyfikatow:', przestarzale);
        _utrwal();
      }
    }
  } catch (blad) {
    dz.ostrzezenie('Blad wczytywania wyjatkow:', blad.message);
    wyjatki = new Map();
  }
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(sciezkaPliku, JSON.stringify(Object.fromEntries(wyjatki), null, 2), 'utf8');
  } catch (blad) {
    dz.ostrzezenie('Blad zapisu wyjatkow:', blad.message);
  }
}

/**
 * Wyjatek obowiazuje tylko dla tego samego certyfikatu i tylko do terminu.
 * Wpisy bez odcisku (sprzed tej wersji) sa niewazne - lepiej zapytac ponownie.
 */
function czyWyjatek(host, odcisk) {
  const h = String(host || '').toLowerCase();
  const w = wyjatkiUlotne.get(h) || wyjatki.get(h);
  if (!w) return false;
  if (!w.odcisk || !w.wazneDo) return false;
  if (Date.parse(w.wazneDo) <= Date.now()) return false;
  if (odcisk === undefined) return true;
  return String(odcisk || '') === w.odcisk;
}

function dodajWyjatek(host, blad) {
  host = String(host || '').toLowerCase().trim();
  if (!host || !/^[a-z0-9.-]+$/.test(host)) return false; // sanityzacja hosta
  const zdarzenie = ostatnieZdarzenia.get(host);
  // Bez odcisku nie ma czego akceptowac. Pamiec zdarzen ginie przy zamknieciu
  // programu, wiec strona ostrzezenia otwarta ponownie z historii nie da rady
  // dodac wyjatku - i dobrze: certyfikat trzeba zobaczyc jeszcze raz.
  if (!zdarzenie || !zdarzenie.odcisk) return false;
  const wpis = {
    dodano: new Date().toISOString(),
    blad: String(blad || zdarzenie.blad || 'reczny wyjatek'),
    odcisk: zdarzenie.odcisk,
    wazneDo: new Date(Date.now() + DNI_WAZNOSCI * 86400000).toISOString(),
  };
  if (zdarzenie.ulotny) { wyjatkiUlotne.set(host, wpis); return true; }
  wyjatki.set(host, wpis);
  _utrwal();
  return true;
}

function usunWyjatek(host) {
  const h = String(host || '').toLowerCase();
  wyjatkiUlotne.delete(h);
  const bylo = wyjatki.delete(h);
  if (bylo) _utrwal();
  return bylo;
}

function listaWyjatkow() {
  return [...wyjatki.entries()].map(([host, meta]) => ({ host, ...meta }));
}

/**
 * Rejestruje globalna obsluge zdarzenia 'certificate-error' aplikacji.
 * @param {import('electron').App} aplikacja
 */
function zarejestrujObsluge(aplikacja) {
  aplikacja.on('certificate-error', (zdarzenie, webContents, url, blad, certyfikat, wywolajZwrotnie) => {
    let host = '';
    try { host = new URL(url).hostname.toLowerCase(); } catch { /* ignoruj */ }

    const odcisk = String((certyfikat && certyfikat.fingerprint) || '');
    if (host) {
      let ulotny = false;
      try { ulotny = !(webContents && webContents.session && webContents.session.isPersistent()); }
      catch { ulotny = false; }
      // Pamiec zdarzen nie moze rosnac bez konca przy dlugim dzialaniu -
      // zdejmujemy najstarszy wpis po przekroczeniu limitu.
      if (ostatnieZdarzenia.size >= LIMIT_ZDARZEN) {
        ostatnieZdarzenia.delete(ostatnieZdarzenia.keys().next().value);
      }
      ostatnieZdarzenia.set(host, { odcisk, blad: String(blad), ulotny });
    }

    if (host && odcisk && czyWyjatek(host, odcisk)) {
      // Uzytkownik wczesniej swiadomie zaakceptowal ryzyko dla tego hosta.
      zdarzenie.preventDefault();
      wywolajZwrotnie(true);
      return;
    }

    // Domyslnie: BLOKUJ i pokaz strone ostrzezenia z mozliwoscia wyjatku.
    wywolajZwrotnie(false);
    if (webContents && !webContents.isDestroyed()) {
      const parametry = new URLSearchParams({
        host,
        url,
        blad: String(blad),
        wystawca: certyfikat && certyfikat.issuerName ? certyfikat.issuerName : 'nieznany',
        podmiot: certyfikat && certyfikat.subjectName ? certyfikat.subjectName : 'nieznany',
      });
      webContents.loadURL('lynx://ostrzezenie-cert/?' + parametry.toString());
    }
  });
}

module.exports = { inicjuj, zarejestrujObsluge, czyWyjatek, dodajWyjatek, usunWyjatek, listaWyjatkow };
