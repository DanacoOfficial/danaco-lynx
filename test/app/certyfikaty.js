// Danaco Lynx - certyfikaty TLS: kazdy blad weryfikacji jest blokowany,
// a karta trafia na lynx://ostrzezenie-cert. Wyjatek zapada per host i jest
// utrwalany w userData. Import wlasnych CA opisuje dokumentacja/ARCHITEKTURA.md.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('certyfikaty');

let sciezkaPliku = null;
/** @type {Map<string, {dodano: string, blad: string}>} host -> metadane wyjatku */
let wyjatki = new Map();

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'wyjatki-certyfikatow.json');
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      wyjatki = new Map(Object.entries(dane));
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

function czyWyjatek(host) { return wyjatki.has(String(host || '').toLowerCase()); }

function dodajWyjatek(host, blad) {
  host = String(host || '').toLowerCase().trim();
  if (!host || !/^[a-z0-9.-]+$/.test(host)) return false; // sanityzacja hosta
  wyjatki.set(host, { dodano: new Date().toISOString(), blad: String(blad || 'reczny wyjatek') });
  _utrwal();
  return true;
}

function usunWyjatek(host) {
  const bylo = wyjatki.delete(String(host || '').toLowerCase());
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

    if (host && czyWyjatek(host)) {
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
