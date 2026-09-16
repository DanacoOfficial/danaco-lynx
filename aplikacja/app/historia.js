// Danaco Lynx - historia w userData/historia.json: deduplikacja kolejnych
// wejsc, gorny limit wpisow, wylacznik historiaWlaczona.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('historia');

const MAKS_WPISOW = 5000; // gorny limit - najstarsze wpisy sa odcinane

let sciezkaPliku = null;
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
    dz.ostrzezenie('Blad wczytywania:', blad.message);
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
    dz.ostrzezenie('Blad zapisu:', blad.message);
  }
}

/** Rejestruje odwiedziny; pomija adresy inne niz http(s). */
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

/** Lista wpisow, najnowsze pierwsze; opcjonalny filtr fraza. */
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
/** Czysci historie: bez `odKiedy` cala, z `odKiedy` tylko wpisy nowsze. */
function wyczysc(odKiedy) {
  if (!odKiedy) {
    const ile = wpisy.length;
    wpisy = [];
    _utrwal();
    return { ok: true, usuniete: ile };
  }
  const prog = new Date(odKiedy).getTime();
  if (Number.isNaN(prog)) return { ok: false, blad: 'Nieprawidlowa data.' };
  const przed = wpisy.length;
  wpisy = wpisy.filter((w) => new Date(w.czas).getTime() < prog);
  _utrwal();
  return { ok: true, usuniete: przed - wpisy.length };
}

module.exports = { inicjuj, dodaj, lista, usun, wyczysc };
