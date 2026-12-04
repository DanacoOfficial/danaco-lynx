// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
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

/**
 * Zapis odlozony i atomowy. Historia rosla do tysiecy wpisow, a kazda
 * nawigacja i kazda zmiana tytulu przepisywala caly plik synchronicznie
 * na sciezce krytycznej (audyt 16.09.2026). Teraz zapisy z jednej chwili
 * skladaja sie w jeden, plik idzie przez .tmp i rename, a zamkniecie
 * programu ma wersje natychmiastowa.
 */
const ODSTEP_ZAPISU_MS = 1500;
let timerZapisu = null;

function _zapiszTeraz() {
  if (!sciezkaPliku) return;
  const tmp = sciezkaPliku + '.tmp';
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(wpisy, null, 0), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, sciezkaPliku);
  } catch (blad) {
    dz.ostrzezenie('Blad zapisu:', blad.message);
    try { fs.unlinkSync(tmp); } catch { /* plik tymczasowy moze nie istniec */ }
  }
}

function _utrwal() {
  if (!sciezkaPliku) return;
  if (timerZapisu) return;
  timerZapisu = setTimeout(() => {
    timerZapisu = null;
    _zapiszTeraz();
  }, ODSTEP_ZAPISU_MS);
  // Odlozony zapis nie moze trzymac programu przy zamykaniu.
  if (typeof timerZapisu.unref === 'function') timerZapisu.unref();
}

/** Natychmiastowy zapis - przed zamknieciem programu i przy zmianie konta. */
function utrwalTeraz() {
  if (timerZapisu) { clearTimeout(timerZapisu); timerZapisu = null; }
  _zapiszTeraz();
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
/** Data RRRR-MM-DD albo pusty ciag - byle co z formularza nie ma prawa filtrowac. */
function _dzien(wartosc) {
  const d = String(wartosc || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

function lista(opcje = {}) {
  const fraza = String(opcje.fraza || '').toLowerCase().trim();
  const limit = Number.isFinite(opcje.limit) ? Number(opcje.limit) : 500;
  // Zakres dat podaje strona jako RRRR-MM-DD. Dzien "do" liczy sie caly,
  // wiec porownujemy sama date wpisu, nie znacznik z godzina.
  const od = _dzien(opcje.od);
  const doDnia = _dzien(opcje.do);
  // Idziemy od konca i konczymy po zebraniu limitu - podpowiedzi omniboksu
  // wolaja to po kazdym znaku, a kopia i odwrocenie 5000 wpisow byly zbedne.
  const wynik = [];
  for (let i = wpisy.length - 1; i >= 0 && wynik.length < limit; i -= 1) {
    const w = wpisy[i];
    const dzien = String(w.czas).slice(0, 10);
    if (od && dzien < od) continue;
    if (doDnia && dzien > doDnia) continue;
    if (fraza && !w.url.toLowerCase().includes(fraza)
      && !(w.tytul || '').toLowerCase().includes(fraza)) continue;
    wynik.push(w);
  }
  return wynik;
}

/**
 * Usuwa pojedynczy wpis po identyfikatorze. Zwraca usuniety wpis (albo null),
 * zeby strona historii mogla zaproponowac cofniecie - inaczej jedno klikniecie
 * w krzyzyk kasowalo wpis bezpowrotnie.
 */
function usun(id) {
  id = Number(id);
  const wpis = wpisy.find((w) => w.id === id) || null;
  if (!wpis) return null;
  wpisy = wpisy.filter((w) => w.id !== id);
  _utrwal();
  return { ...wpis };
}

/** Wstawia wpis z powrotem (cofniecie usuniecia), zachowujac jego czas. */
function wstaw(wpis) {
  if (!wpis || !wpis.url) return false;
  if (wpisy.some((w) => w.id === wpis.id)) return true;
  wpisy.push({
    id: Number(wpis.id) || ++licznikId,
    url: String(wpis.url),
    tytul: String(wpis.tytul || wpis.url),
    czas: String(wpis.czas || new Date().toISOString()),
  });
  wpisy.sort((a, b) => new Date(a.czas).getTime() - new Date(b.czas).getTime());
  if (Number(wpis.id) > licznikId) licznikId = Number(wpis.id);
  _utrwal();
  return true;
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

/**
 * Historia jako CSV (separator srednik, kodowanie UTF-8 z BOM) - Excel otwiera
 * taki plik bez kreatora importu, a kancelaria rozlicza z niego czas pracy.
 * Cudzyslow w polu podwajamy, jak chce RFC 4180.
 */
function csv(opcje) {
  const pole = (w) => '"' + String(w == null ? '' : w).replace(/"/g, '""') + '"';
  const wiersze = [['Czas', 'Tytul', 'Adres'].map(pole).join(';')];
  for (const w of lista(opcje || {})) {
    wiersze.push([new Date(w.czas).toISOString(), w.tytul || '', w.url].map(pole).join(';'));
  }
  return '\ufeff' + wiersze.join('\r\n') + '\r\n';
}

module.exports = {
  csv,
  utrwalTeraz, inicjuj, dodaj, lista, usun, wstaw, wyczysc };
