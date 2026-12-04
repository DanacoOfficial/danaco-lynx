// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - menedzer hasel na kluczu systemowym. Bez safeStorage modul
// ODMAWIA zapisu; login zostaje czytelny, bo nie jest sekretem.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { safeStorage } = require('electron');
const { dziennik } = require('./dziennik');
const dz = dziennik('hasla');

let sciezkaPliku = null;
let dane = [];

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'hasla.json');
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const wczytane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      dane = Array.isArray(wczytane) ? wczytane : [];
    }
  } catch (blad) {
    dz.ostrzezenie('Nie udalo sie wczytac magazynu:', blad.message);
    dane = [];
  }
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    // Zapis 0600 - tylko wlasciciel (dodatkowa warstwa poza szyfrowaniem tresci).
    // Przez plik tymczasowy i rename, bo przerwany zapis niszczyl caly magazyn.
    const tmp = sciezkaPliku + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(dane, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, sciezkaPliku);
    try { fs.chmodSync(sciezkaPliku, 0o600); } catch { /* np. Windows */ }
  } catch (blad) {
    dz.ostrzezenie('Blad zapisu:', blad.message);
  }
}

// Normalizacja domeny (logika czysta - testowalna bez GUI).
/** URL lub host do golej nazwy hosta (bez schematu, portu, sciezki, www.). */
function normalizujDomene(wejscie) {
  let s = String(wejscie || '').trim().toLowerCase();
  if (!s) return '';
  if (!/^[a-z]+:\/\//.test(s)) s = 'https://' + s; // dodaj schemat do parsowania
  try {
    let host = new URL(s).hostname;
    if (host.startsWith('www.')) host = host.slice(4);
    return host;
  } catch {
    return '';
  }
}

/** Czy dwie domeny sa "te same" (po normalizacji). */
function tozsameDomeny(a, b) {
  const na = normalizujDomene(a);
  const nb = normalizujDomene(b);
  return na !== '' && na === nb;
}

// Stan szyfrowania.
function stanSzyfrowania() {
  let dostepne = false;
  let backend = 'unknown';
  try { dostepne = safeStorage.isEncryptionAvailable(); } catch { dostepne = false; }
  try {
    if (typeof safeStorage.getSelectedStorageBackend === 'function') {
      backend = safeStorage.getSelectedStorageBackend();
    }
  } catch { backend = 'unknown'; }
  // 'basic_text' = brak prawdziwego keyringa na Linux -> tylko obfuskacja.
  const slabe = backend === 'basic_text';
  return { dostepne, backend, slabe };
}

function _szyfruj(jawne) {
  const buf = safeStorage.encryptString(String(jawne));
  return Buffer.from(buf).toString('base64');
}

function _odszyfruj(base64) {
  const buf = Buffer.from(String(base64 || ''), 'base64');
  return safeStorage.decryptString(buf);
}

// CRUD.
/** Lista wpisow BEZ hasel (do menedzera i podpowiedzi). */
function lista() {
  return dane.map((w) => ({
    id: w.id,
    domena: w.domena,
    login: w.login,
    url: w.url || '',
    utworzono: w.utworzono,
    zmodyfikowano: w.zmodyfikowano,
  })).sort((a, b) => a.domena.localeCompare(b.domena, 'pl') || a.login.localeCompare(b.login, 'pl'));
}

/** Wpisy pasujace do domeny lub URL, bez hasel. */
function dlaDomeny(urlLubHost) {
  const d = normalizujDomene(urlLubHost);
  if (!d) return [];
  return dane
    .filter((w) => w.domena === d)
    .map((w) => ({ id: w.id, domena: w.domena, login: w.login }));
}

/** Zapisuje wpis; aktualizuje przy tej samej domenie i loginie. */
function zapisz({ domena, login, haslo, url }) {
  const st = stanSzyfrowania();
  if (!st.dostepne) {
    return { ok: false, blad: 'Szyfrowanie systemowe niedostępne — zapis hasła wstrzymany, nie przechowujemy go jawnym tekstem.' };
  }
  const d = normalizujDomene(domena || url);
  const l = String(login || '').trim();
  const h = String(haslo == null ? '' : haslo);
  if (!d) return { ok: false, blad: 'Niepoprawna domena.' };
  if (!h) return { ok: false, blad: 'Puste haslo.' };

  let hasloEnc;
  try { hasloEnc = _szyfruj(h); } catch (blad) {
    return { ok: false, blad: 'Szyfrowanie nie powiodlo sie: ' + blad.message };
  }
  const teraz = Date.now();
  const istniejacy = dane.find((w) => w.domena === d && w.login === l);
  if (istniejacy) {
    istniejacy.hasloEnc = hasloEnc;
    istniejacy.url = String(url || istniejacy.url || '');
    istniejacy.zmodyfikowano = teraz;
    _utrwal();
    return { ok: true, id: istniejacy.id, zaktualizowano: true };
  }
  const wpis = {
    id: crypto.randomUUID(),
    domena: d, login: l, hasloEnc,
    url: String(url || ''), utworzono: teraz, zmodyfikowano: teraz,
  };
  dane.push(wpis);
  _utrwal();
  return { ok: true, id: wpis.id, zaktualizowano: false };
}

/** Odszyfrowuje pojedyncze haslo (podglad / autouzupelnianie). */
function pobierzHaslo(id) {
  const w = dane.find((x) => x.id === id);
  if (!w) return { ok: false, blad: 'Nie znaleziono wpisu.' };
  const st = stanSzyfrowania();
  if (!st.dostepne) return { ok: false, blad: 'Szyfrowanie niedostępne — nie można odczytać hasła.' };
  try {
    return { ok: true, login: w.login, haslo: _odszyfruj(w.hasloEnc), domena: w.domena };
  } catch (blad) {
    return { ok: false, blad: 'Odszyfrowanie nie powiodlo sie: ' + blad.message };
  }
}

/** Zwraca dane logowania (login+haslo) dla domeny; opcjonalnie po id. */
function danaLogowania(urlLubHost, id) {
  const d = normalizujDomene(urlLubHost);
  const kandydaci = dane.filter((w) => w.domena === d);
  const w = id ? kandydaci.find((x) => x.id === id) : kandydaci[0];
  if (!w) return { ok: false };
  const wynik = pobierzHaslo(w.id);
  return wynik.ok ? { ok: true, login: w.login, haslo: wynik.haslo, domena: w.domena } : wynik;
}

function usun(id) {
  const przed = dane.length;
  dane = dane.filter((w) => w.id !== id);
  if (dane.length !== przed) { _utrwal(); return true; }
  return false;
}

// Generator hasel na crypto.randomInt, z tasowaniem Fishera-Yatesa.
const ZBIORY = {
  male: 'abcdefghijkmnpqrstuvwxyz',          // bez l, o (czytelnosc)
  duze: 'ABCDEFGHJKLMNPQRSTUVWXYZ',          // bez I, O
  cyfry: '23456789',                          // bez 0, 1
  znaki: '!@#$%^&*()-_=+[]{};:,.?',
};

function generujHaslo(dlugosc = 20, opcje = {}) {
  const o = {
    male: opcje.male !== false,
    duze: opcje.duze !== false,
    cyfry: opcje.cyfry !== false,
    znaki: opcje.znaki !== false,
  };
  const dl = Math.max(8, Math.min(128, Number(dlugosc) || 20));
  const klasy = [];
  if (o.male) klasy.push(ZBIORY.male);
  if (o.duze) klasy.push(ZBIORY.duze);
  if (o.cyfry) klasy.push(ZBIORY.cyfry);
  if (o.znaki) klasy.push(ZBIORY.znaki);
  if (klasy.length === 0) klasy.push(ZBIORY.male, ZBIORY.duze, ZBIORY.cyfry);

  const pula = klasy.join('');
  const znaki = [];
  // Po jednym znaku z kazdej wybranej klasy (o ile dlugosc na to pozwala).
  for (const k of klasy) {
    if (znaki.length < dl) znaki.push(k[crypto.randomInt(k.length)]);
  }
  while (znaki.length < dl) znaki.push(pula[crypto.randomInt(pula.length)]);
  // Tasowanie Fisher-Yates z CSPRNG.
  for (let i = znaki.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [znaki[i], znaki[j]] = [znaki[j], znaki[i]];
  }
  return znaki.join('');
}

/** Prosta ocena sily hasla (0-4) - do wskaznika w UI. */
function ocenaSily(haslo) {
  const h = String(haslo || '');
  let pkt = 0;
  if (h.length >= 12) pkt++;
  if (h.length >= 16) pkt++;
  if (/[a-z]/.test(h) && /[A-Z]/.test(h)) pkt++;
  if (/[0-9]/.test(h) && /[^a-zA-Z0-9]/.test(h)) pkt++;
  return Math.min(4, pkt);
}

// Propozycja zapisu czeka tutaj, a pytanie pokazuje powloka - baner w stronie
// ginal razem z nawigacja po zalogowaniu. Zapis wylacznie po zgodzie.
/** Jedno oczekujace zgloszenie: {domena, url, login, haslo, czas}. */
let oczekujace = null;
/** Po tym czasie propozycja przepada, nawet jesli nikt jej nie zamknal. */
const TERMIN_PROPOZYCJI_MS = 3 * 60 * 1000;

/** Odklada dane logowania do decyzji. Zwraca opis BEZ hasla. */
function odlozPropozycje({ url, login, haslo }) {
  const domena = normalizujDomene(url);
  const h = String(haslo == null ? '' : haslo);
  if (!domena || !h) return null;
  oczekujace = { domena, url: String(url || ''), login: String(login || '').trim(),
    haslo: h, czas: Date.now() };
  return { domena, login: oczekujace.login };
}

/** Czy propozycja jest wciaz wazna. */
function _swieza() {
  return Boolean(oczekujace) && (Date.now() - oczekujace.czas) < TERMIN_PROPOZYCJI_MS;
}

/** Zapisuje odlozona propozycje po zgodzie uzytkownika. */
function zapiszPropozycje() {
  if (!_swieza()) { oczekujace = null; return { ok: false, blad: 'Propozycja wygasla.' }; }
  const dane = oczekujace;
  oczekujace = null;
  return zapisz({ domena: dane.domena, url: dane.url, login: dane.login, haslo: dane.haslo });
}

/** Odrzuca odlozona propozycje. */
function odrzucPropozycje() { oczekujace = null; return true; }

module.exports = {
  inicjuj,
  odlozPropozycje,
  zapiszPropozycje,
  odrzucPropozycje,
  stanSzyfrowania,
  lista,
  dlaDomeny,
  zapisz,
  pobierzHaslo,
  danaLogowania,
  usun,
  generujHaslo,
  ocenaSily,
  normalizujDomene,
  tozsameDomeny,
};
