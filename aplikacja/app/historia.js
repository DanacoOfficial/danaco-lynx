// =============================================================================
// Danaco Lynx - historia przegladania (proces glowny)
//
// Magazyn JSON w katalogu userData (userData/historia.json). Swiadomie NIE
// uzywamy SQLite, by uniknac natywnych zaleznosci (kompilacja pod kazda
// platforme) - dla firmowej przegladarki wolumen wpisow jest umiarkowany,
// a plik JSON jest w pelni przenosny i latwy do audytu.
//
// Zasady:
//  - zapisujemy wylacznie odwiedziny stron http(s); adresy lynx:// oraz puste
//    sa pomijane (to strony wewnetrzne, nie tresc uzytkownika),
//  - kolejne wejscia na ten sam URL aktualizuja znacznik czasu istniejacego
//    wpisu (deduplikacja), zamiast mnozyc identyczne pozycje,
//  - zapis mozna wylaczyc w ustawieniach (prywatnosc) - patrz main.js.
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAKS_WPISOW = 5000; // gorny limit - najstarsze wpisy sa odcinane

let sciezkaPliku = null;
/** @type {Array<{id:number, url:string, tytul:string, czas:string}>} */
let wpisy = [];
let licznikId = 0;

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'historia.json');
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      if (Array.isArray(dane)) wpisy = dane;
    }
  } catch (blad) {
    console.warn('[historia] Blad wczytywania:', blad.message);
    wpisy = [];
  }
  licznikId = wpisy.reduce((maks, w) => Math.max(maks, Number(w.id) || 0), 0);
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(sciezkaPliku, JSON.stringify(wpisy, null, 0), 'utf8');
  } catch (blad) {
    console.warn('[historia] Blad zapisu:', blad.message);
  }
}

/**
 * Rejestruje odwiedziny. Pomija adresy inne niz http(s).
 * @param {string} url
 * @param {string} tytul
 */
function dodaj(url, tytul) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) return false; // tylko realne strony WWW

  // Deduplikacja: jesli ostatnim wpisem jest ten sam URL, tylko odswiez czas/tytul.
  const ostatni = wpisy[wpisy.length - 1];
  if (ostatni && ostatni.url === url) {
    ostatni.czas = new Date().toISOString();
    if (tytul) ostatni.tytul = String(tytul);
    _utrwal();
    return true;
  }

  wpisy.push({
    id: ++licznikId,
    url,
    tytul: String(tytul || url),
    czas: new Date().toISOString(),
  });
  if (wpisy.length > MAKS_WPISOW) wpisy = wpisy.slice(wpisy.length - MAKS_WPISOW);
  _utrwal();
  return true;
}

/**
 * Lista wpisow (najnowsze pierwsze), opcjonalnie filtrowana fraza.
 * @param {{fraza?: string, limit?: number}} [opcje]
 */
function lista(opcje = {}) {
  const fraza = String(opcje.fraza || '').toLowerCase().trim();
  const limit = Number.isFinite(opcje.limit) ? Number(opcje.limit) : 500;
  let wynik = [...wpisy].reverse();
  if (fraza) {
    wynik = wynik.filter(
      (w) => w.url.toLowerCase().includes(fraza) || (w.tytul || '').toLowerCase().includes(fraza),
    );
  }
  return wynik.slice(0, limit);
}

/** Usuwa pojedynczy wpis po identyfikatorze. */
function usun(id) {
  id = Number(id);
  const przed = wpisy.length;
  wpisy = wpisy.filter((w) => w.id !== id);
  if (wpisy.length !== przed) { _utrwal(); return true; }
  return false;
}

/** Czysci cala historie. */
function wyczysc() {
  wpisy = [];
  _utrwal();
  return true;
}

module.exports = { inicjuj, dodaj, lista, usun, wyczysc };
