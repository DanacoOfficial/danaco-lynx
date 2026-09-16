// =============================================================================
// Danaco Lynx - zakladki (proces glowny)
// Magazyn JSON w userData/zakladki.json (analogicznie do historii i ustawien).
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');

let sciezkaPliku = null;
/** @type {Array<{id:number, url:string, tytul:string, czas:string}>} */
let pozycje = [];
let licznikId = 0;

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'zakladki.json');
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      if (Array.isArray(dane)) pozycje = dane;
    }
  } catch (blad) {
    console.warn('[zakladki] Blad wczytywania:', blad.message);
    pozycje = [];
  }
  licznikId = pozycje.reduce((maks, p) => Math.max(maks, Number(p.id) || 0), 0);
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(sciezkaPliku, JSON.stringify(pozycje, null, 2), 'utf8');
  } catch (blad) {
    console.warn('[zakladki] Blad zapisu:', blad.message);
  }
}

function _normalizuj(url) { return String(url || '').trim(); }

function czyZakladka(url) {
  url = _normalizuj(url);
  return pozycje.some((p) => p.url === url);
}

/**
 * Dodaje zakladke (tylko http(s) lub lynx://). Ignoruje duplikaty URL.
 * @returns {boolean} czy zakladka zostala dodana
 */
function dodaj(url, tytul) {
  url = _normalizuj(url);
  if (!/^https?:\/\//i.test(url) && !/^lynx:\/\//i.test(url)) return false;
  if (czyZakladka(url)) return false;
  pozycje.push({
    id: ++licznikId,
    url,
    tytul: String(tytul || url),
    czas: new Date().toISOString(),
  });
  _utrwal();
  return true;
}

/** Usuwa zakladke po identyfikatorze. */
function usun(id) {
  id = Number(id);
  const przed = pozycje.length;
  pozycje = pozycje.filter((p) => p.id !== id);
  if (pozycje.length !== przed) { _utrwal(); return true; }
  return false;
}

/** Usuwa zakladke po adresie URL (uzywane przez gwiazdke w pasku adresu). */
function usunPoUrl(url) {
  url = _normalizuj(url);
  const przed = pozycje.length;
  pozycje = pozycje.filter((p) => p.url !== url);
  if (pozycje.length !== przed) { _utrwal(); return true; }
  return false;
}

/**
 * Przelacza stan zakladki dla adresu: dodaje jesli brak, usuwa jesli istnieje.
 * @returns {boolean} czy po operacji URL jest zakladka
 */
function przelacz(url, tytul) {
  if (czyZakladka(url)) { usunPoUrl(url); return false; }
  dodaj(url, tytul);
  return true;
}

function lista() { return [...pozycje]; }

module.exports = { inicjuj, dodaj, usun, usunPoUrl, przelacz, czyZakladka, lista };
