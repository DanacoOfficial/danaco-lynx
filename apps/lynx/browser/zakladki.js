// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - zakladki: magazyn JSON w userData/zakladki.json.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('zakladki');

let sciezkaPliku = null;
/** @type {Array<{id:number, url:string, tytul:string, czas:string, folder:string}>} */
let pozycje = [];
let licznikId = 0;

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'zakladki.json');
  pozycje = [];
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      if (Array.isArray(dane)) pozycje = dane;
    }
  } catch (blad) {
    dz.ostrzezenie('Blad wczytywania:', blad.message);
    pozycje = [];
  }
  licznikId = pozycje.reduce((maks, p) => Math.max(maks, Number(p.id) || 0), 0);
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    // Zapis atomowy z prawami wlasciciela - jak w magazynie wspolnym.
    const tmp = sciezkaPliku + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(pozycje, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, sciezkaPliku);
  } catch (blad) {
    dz.ostrzezenie('Blad zapisu:', blad.message);
  }
}

function _normalizuj(url) { return String(url || '').trim(); }

function czyZakladka(url) {
  url = _normalizuj(url);
  return pozycje.some((p) => p.url === url);
}

/** Dodaje zakladke (http(s) albo lynx://); duplikat URL zwraca false. */
function dodaj(url, tytul, folder) {
  url = _normalizuj(url);
  if (!/^https?:\/\//i.test(url) && !/^lynx:\/\//i.test(url)) return false;
  if (czyZakladka(url)) return false;
  pozycje.push({
    id: ++licznikId,
    url,
    tytul: String(tytul || url),
    czas: new Date().toISOString(),
    // Folder to zwykla nazwa: plaska lista z jednym poziomem grupowania
    // wystarcza na pasek i na import z Chrome, a nie wprowadza drzewa,
    // ktorego i tak nie da sie sensownie pokazac w jednym wierszu paska.
    folder: String(folder || '').trim().slice(0, 60),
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

/** Usuwa zakladke po adresie URL (gwiazdka w pasku). */
function usunPoUrl(url) {
  url = _normalizuj(url);
  const przed = pozycje.length;
  pozycje = pozycje.filter((p) => p.url !== url);
  if (pozycje.length !== przed) { _utrwal(); return true; }
  return false;
}

/** Przelacza zakladke dla adresu; zwraca stan po operacji. */
function przelacz(url, tytul) {
  if (czyZakladka(url)) { usunPoUrl(url); return false; }
  dodaj(url, tytul);
  return true;
}

function lista() { return [...pozycje]; }

/** Zmienia tytul zakladki. */
function zmienTytul(id, tytul) {
  return zmien(id, { tytul });
}

/**
 * Zmiana wpisu: tytul, adres albo folder. Adres tez da sie poprawic -
 * przeniesiona z Chrome zakladka z nieaktualnym URL-em nie wymaga juz
 * usuniecia i dodania od nowa (audyt 16.09.2026).
 */
function zmien(id, czesc) {
  id = Number(id);
  const z = pozycje.find((p) => p.id === id);
  if (!z) return false;
  const c = czesc || {};
  if (typeof c.tytul === 'string') z.tytul = c.tytul.trim() || z.url;
  if (typeof c.folder === 'string') z.folder = c.folder.trim().slice(0, 60);
  if (typeof c.url === 'string') {
    const nowy = _normalizuj(c.url);
    if (!/^https?:\/\//i.test(nowy) && !/^lynx:\/\//i.test(nowy)) return false;
    if (nowy !== z.url && czyZakladka(nowy)) return false; // duplikat adresu
    z.url = nowy;
  }
  _utrwal();
  return true;
}

/** Spis folderow (bez pustego) posortowany alfabetycznie. */
/**
 * Przesuwa zakladke w kolejnosci o `krok` pozycji (w obrebie calej listy).
 * Pasek zakladek i menedzer czytaja te kolejnosc, wiec to jedyny sposob
 * uporzadkowania wpisow bez przeciagania mysza.
 */
function przesun(id, krok) {
  const i = pozycje.findIndex((z) => z.id === id);
  if (i < 0) return false;
  const cel = Math.max(0, Math.min(pozycje.length - 1, i + (Number(krok) || 0)));
  if (cel === i) return false;
  const [wpis] = pozycje.splice(i, 1);
  pozycje.splice(cel, 0, wpis);
  _utrwal();
  return true;
}

function foldery() {
  const zbior = new Set(pozycje.map((p) => String(p.folder || '').trim()).filter(Boolean));
  return [...zbior].sort((a, b) => a.localeCompare(b, 'pl'));
}

/** Zmienia nazwe folderu we wszystkich wpisach; pusta nazwa rozwiazuje folder. */
function zmienFolder(stara, nowa) {
  const zrodlo = String(stara || '').trim();
  const cel = String(nowa || '').trim().slice(0, 60);
  let zmienione = 0;
  for (const z of pozycje) {
    if (String(z.folder || '').trim() !== zrodlo) continue;
    z.folder = cel;
    zmienione += 1;
  }
  if (zmienione) _utrwal();
  return zmienione;
}

module.exports = {
  przesun,
  zmienTytul, zmien, foldery, zmienFolder,
  inicjuj, dodaj, usun, usunPoUrl, przelacz, czyZakladka, lista };
