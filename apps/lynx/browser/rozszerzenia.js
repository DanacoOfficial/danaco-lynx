// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - menedzer rozszerzen Chrome (MV3). Tor podstawowy to natywne
// session.extensions; warstwa chrome.* opcjonalna (DECYZJA-LICENCJA-ECE.md).
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { session } = require('electron');

let ChromeExtensions = null;
try {
  // Modul opcjonalny: moze go nie byc albo odmowi startu bez licencji.
  ({ ElectronChromeExtensions: ChromeExtensions } = require('electron-chrome-extensions'));
} catch {
  ChromeExtensions = null;
}

/** @type {any} */ let instancjaChrome = null;
let warstwaChromeAktywna = false;

// Stan trwaly
let sciezkaStanu = null;          // userData/rozszerzenia.json
let katalogUzytkownika = null;    // userData/rozszerzenia/  (wtyczki "dograne")
let katalogWbudowany = null;      // app/rozszerzenia/       (wtyczki firmowe)

/** Rejestr wpisow, kluczowany sciezka katalogu rozszerzenia. */
const wpisy = new Map();

/** Klucz logu bledu zapisu, by nie spamowac konsoli. */
const { dziennik } = require('./dziennik');
const dz = dziennik('rozszerzenia');

/** Zgodnosc z dotychczasowymi wywolaniami _log('warn'|'log'|'error', ...). */
function _log(poziom, ...a) {
  const mapa = { warn: 'ostrzezenie', error: 'blad', log: 'informacja' };
  dz[mapa[poziom] || 'informacja'](...a);
}

// Trwalosc stanu: { "<sciezka>": { "wlaczone": bool } }.
function _wczytajStan() {
  try {
    if (sciezkaStanu && fs.existsSync(sciezkaStanu)) {
      return JSON.parse(fs.readFileSync(sciezkaStanu, 'utf8')) || {};
    }
  } catch (blad) {
    _log('warn', 'Nie udalo sie wczytac stanu:', blad.message);
  }
  return {};
}

function _zapiszStan() {
  if (!sciezkaStanu) return;
  const stan = {};
  for (const [sciezka, w] of wpisy) {
    // Zapamietujemy tylko wpisy uzytkownika oraz jawne wylaczenia wbudowanych.
    if (!w.wbudowane || w.wlaczone === false) {
      stan[sciezka] = { wlaczone: w.wlaczone !== false, wbudowane: w.wbudowane };
    }
  }
  try {
    fs.mkdirSync(path.dirname(sciezkaStanu), { recursive: true });
    fs.writeFileSync(sciezkaStanu, JSON.stringify(stan, null, 2), 'utf8');
  } catch (blad) {
    _log('warn', 'Blad zapisu stanu:', blad.message);
  }
}

/** Inicjalizacja - po app.ready, przed zaladujStartowe(). */
function inicjuj(userData, katalogWbudowanychRozszerzen) {
  sciezkaStanu = path.join(userData, 'rozszerzenia.json');
  katalogUzytkownika = path.join(userData, 'rozszerzenia');
  katalogWbudowany = katalogWbudowanychRozszerzen;
  try { fs.mkdirSync(katalogUzytkownika, { recursive: true }); } catch { /* ignore */ }
}

// Odczyt manifestu (dla listy - dziala takze dla wtyczek wylaczonych).
function _czytajManifest(sciezka) {
  try {
    const surowy = fs.readFileSync(path.join(sciezka, 'manifest.json'), 'utf8');
    return JSON.parse(surowy);
  } catch {
    return null;
  }
}

/** Buduje/odswieza wpis w rejestrze na podstawie manifestu na dysku. */
function _rejestrujKatalog(sciezka, { wbudowane, wlaczone }) {
  const manifest = _czytajManifest(sciezka);
  const istniejacy = wpisy.get(sciezka);
  const wpis = istniejacy || {
    sciezka, wlaczone: wlaczone !== false, wbudowane: Boolean(wbudowane),
    id: null, nazwa: '', wersja: '', manifest: null, zaladowane: false, blad: null,
  };
  if (typeof wlaczone === 'boolean') wpis.wlaczone = wlaczone;
  wpis.wbudowane = Boolean(wbudowane);
  wpis.manifest = manifest;
  if (manifest) {
    wpis.nazwa = manifest.name || path.basename(sciezka);
    wpis.wersja = manifest.version || '?';
    wpis.blad = null;
  } else {
    wpis.nazwa = wpis.nazwa || path.basename(sciezka);
    wpis.blad = 'brak lub niepoprawny manifest.json (rozszerzenie musi byc rozpakowane)';
  }
  wpisy.set(sciezka, wpis);
  return wpis;
}

// Natywne ladowanie/odladowanie pojedynczego rozszerzenia w sesji domyslnej.
function _api() {
  const ses = session.defaultSession;
  return ses.extensions || ses; // Electron >= 35: ses.extensions; starsze: ses
}

async function _zaladujDoSesji(wpis) {
  if (!wpis.manifest) { wpis.zaladowane = false; return; }
  try {
    const rozszerzenie = await _api().loadExtension(wpis.sciezka, { allowFileAccess: false });
    wpis.id = rozszerzenie.id;
    wpis.nazwa = rozszerzenie.name || wpis.nazwa;
    wpis.wersja = rozszerzenie.version || wpis.wersja;
    wpis.manifest = rozszerzenie.manifest || wpis.manifest;
    wpis.zaladowane = true;
    wpis.blad = null;
    _log('log', 'Zaladowano:', wpis.nazwa, wpis.wersja);
  } catch (blad) {
    wpis.zaladowane = false;
    wpis.blad = blad.message;
    _log('warn', 'Blad ladowania', path.basename(wpis.sciezka) + ':', blad.message);
  }
}

function _odladujZSesji(wpis) {
  if (!wpis.id) { wpis.zaladowane = false; return; }
  try {
    _api().removeExtension(wpis.id);
  } catch (blad) {
    _log('warn', 'Blad odladowania', wpis.nazwa + ':', blad.message);
  }
  wpis.zaladowane = false;
}

// Skanowanie katalogow i ladowanie startowe.
function _podkatalogi(katalog) {
  try {
    return fs.readdirSync(katalog, { withFileTypes: true })
      .filter((w) => w.isDirectory())
      .map((w) => path.join(katalog, w.name));
  } catch {
    return [];
  }
}

/** Rejestruje wszystkie wtyczki i laduje te wlaczone. */
async function zaladujStartowe() {
  const stan = _wczytajStan();

  // Warstwa opcjonalna chrome.* (nie blokuje toru natywnego).
  if (ChromeExtensions && !instancjaChrome) {
    try {
      instancjaChrome = new ChromeExtensions({
        // Decyzja Operatora z 30.07: DECYZJA-LICENCJA-ECE.md.
        license: process.env.LYNX_ECE_LICENSE || 'GPL-3.0',
        session: session.defaultSession,
      });
      warstwaChromeAktywna = true;
      _log('log', 'Warstwa electron-chrome-extensions aktywna.');
    } catch (blad) {
      warstwaChromeAktywna = false;
      instancjaChrome = null;
      _log('warn', 'electron-chrome-extensions nieaktywne (tor natywny):', blad.message);
    }
  }

  // 1) Wbudowane firmowe rozszerzenia z app/rozszerzenia.
  for (const sciezka of _podkatalogi(katalogWbudowany || '')) {
    const zapis = stan[sciezka];
    _rejestrujKatalog(sciezka, { wbudowane: true, wlaczone: zapis ? zapis.wlaczone : true });
  }
  // 2) Rozszerzenia uzytkownika z userData/rozszerzenia.
  for (const sciezka of _podkatalogi(katalogUzytkownika || '')) {
    const zapis = stan[sciezka];
    _rejestrujKatalog(sciezka, { wbudowane: false, wlaczone: zapis ? zapis.wlaczone : true });
  }
  // 3) Zapamietane sciezki spoza tych katalogow, ladowane w miejscu.
  for (const [sciezka, zapis] of Object.entries(stan)) {
    if (wpisy.has(sciezka)) continue;
    if (!fs.existsSync(sciezka)) continue; // katalog usuniety poza aplikacja
    _rejestrujKatalog(sciezka, { wbudowane: false, wlaczone: zapis.wlaczone });
  }

  // Ladowanie wlaczonych.
  const wynik = { zaladowane: [], bledy: [] };
  for (const wpis of wpisy.values()) {
    if (wpis.wlaczone === false) continue;
    await _zaladujDoSesji(wpis);
    if (wpis.zaladowane) wynik.zaladowane.push(`${wpis.nazwa} (${wpis.wersja})`);
    else if (wpis.blad) wynik.bledy.push({ katalog: path.basename(wpis.sciezka), blad: wpis.blad });
  }
  _zapiszStan();
  return wynik;
}

// API menedzera (uzywane przez IPC / strone lynx://rozszerzenia).
/** Zwraca liste wpisow z detalami (bezpieczna do wyslania do renderera). */
function lista() {
  const out = [];
  for (const w of wpisy.values()) {
    // Odswiez manifest wtyczek wylaczonych (moga byc bez id).
    if (!w.manifest) w.manifest = _czytajManifest(w.sciezka);
    const m = w.manifest || {};
    out.push({
      sciezka: w.sciezka,
      id: w.id,
      nazwa: w.nazwa || (m.name || path.basename(w.sciezka)),
      wersja: w.wersja || m.version || '?',
      opis: m.description || '',
      wersjaManifestu: m.manifest_version || null,
      uprawnienia: Array.isArray(m.permissions) ? m.permissions : [],
      uprawnieniaHostow: Array.isArray(m.host_permissions) ? m.host_permissions : [],
      uprawnieniaOpcjonalne: Array.isArray(m.optional_permissions) ? m.optional_permissions : [],
      // Przycisk akcji i strona opcji z manifestu - bez tego rozszerzenie
      // dawalo sie wlaczyc, ale nie dawalo sie go uzyc ani skonfigurowac.
      akcja: _akcja(m),
      stronaOpcji: _stronaOpcji(m),
      wlaczone: w.wlaczone !== false,
      zaladowane: w.zaladowane,
      wbudowane: w.wbudowane,
      blad: w.blad,
    });
  }
  // Wbudowane najpierw, potem alfabetycznie.
  out.sort((a, b) => (Number(b.wbudowane) - Number(a.wbudowane)) || a.nazwa.localeCompare(b.nazwa, 'pl'));
  return out;
}

/** Przycisk akcji z manifestu (MV3 `action`, MV2 `browser_action`/`page_action`). */
function _akcja(m) {
  const a = m.action || m.browser_action || m.page_action;
  if (!a) return null;
  const ikony = a.default_icon;
  let ikona = null;
  if (typeof ikony === 'string') ikona = ikony;
  else if (ikony && typeof ikony === 'object') {
    const klucze = Object.keys(ikony).sort((x, y) => Number(y) - Number(x));
    if (klucze.length) ikona = ikony[klucze[0]];
  }
  return {
    tytul: a.default_title || m.name || '',
    okno: a.default_popup || null,
    ikona,
  };
}

/** Strona opcji z manifestu (`options_ui.page` albo stare `options_page`). */
function _stronaOpcji(m) {
  if (m.options_ui && m.options_ui.page) return String(m.options_ui.page);
  if (m.options_page) return String(m.options_page);
  return null;
}

/**
 * Adres strony rozszerzenia (okno akcji albo opcje) gotowy do otwarcia w karcie.
 * Zwraca null, gdy rozszerzenie nie jest zaladowane albo nie ma takiej strony.
 */
function adresStrony(sciezka, rodzaj) {
  const w = wpisy.get(String(sciezka));
  if (!w || !w.zaladowane || !w.id) return null;
  const m = w.manifest || _czytajManifest(w.sciezka) || {};
  const wzgledna = rodzaj === 'opcje' ? _stronaOpcji(m) : (_akcja(m) || {}).okno;
  if (!wzgledna) return null;
  return 'chrome-extension://' + w.id + '/' + String(wzgledna).replace(/^\/+/, '');
}

/** Metadane warstwy chrome.* i toru natywnego (do naglowka strony). */
function stanWarstwy() {
  return {
    warstwaChrome: warstwaChromeAktywna,
    pakietDostepny: Boolean(ChromeExtensions),
    silnik: 'session.extensions (natywny Electron)',
  };
}

async function wlacz(sciezka) {
  const w = wpisy.get(String(sciezka));
  if (!w) return false;
  w.wlaczone = true;
  if (!w.zaladowane) await _zaladujDoSesji(w);
  _zapiszStan();
  return true;
}

async function wylacz(sciezka) {
  const w = wpisy.get(String(sciezka));
  if (!w) return false;
  w.wlaczone = false;
  _odladujZSesji(w);
  _zapiszStan();
  return true;
}

/** Usuwa wpis; wtyczke uzytkownika takze z dysku, wbudowana tylko wylacza. */
async function usun(sciezka) {
  const w = wpisy.get(String(sciezka));
  if (!w) return false;
  _odladujZSesji(w);
  const wUzytkownika = katalogUzytkownika && w.sciezka.startsWith(katalogUzytkownika + path.sep);
  if (w.wbudowane) {
    // Nie kasujemy plikow firmowych; zostawiamy trwale wylaczenie.
    w.wlaczone = false;
    _zapiszStan();
    return true;
  }
  let skasowane = true;
  if (wUzytkownika) {
    try { fs.rmSync(w.sciezka, { recursive: true, force: true }); } catch (blad) {
      _log('warn', 'Nie udalo sie skasowac katalogu:', blad.message);
      skasowane = false;
    }
  }
  wpisy.delete(w.sciezka);
  _zapiszStan();
  // Gdy pliki zostaly na dysku, nie melduj powodzenia - strona pokaze porazke.
  return skasowane;
}

/** Instaluje wtyczke z rozpakowanego katalogu: kopiuje, rejestruje, laduje. */
async function zaladujRozpakowane(zrodlo) {
  zrodlo = String(zrodlo || '');
  if (!zrodlo || !fs.existsSync(zrodlo) || !fs.statSync(zrodlo).isDirectory()) {
    return { ok: false, blad: 'Wskazana sciezka nie jest katalogiem.' };
  }
  const manifest = _czytajManifest(zrodlo);
  if (!manifest) {
    return { ok: false, blad: 'Katalog nie zawiera poprawnego manifest.json (musi byc ROZPAKOWANE rozszerzenie).' };
  }
  // Nazwa docelowego katalogu: bezpieczny slug z nazwy wtyczki + sufiks unikalny.
  const bazowa = String(manifest.name || path.basename(zrodlo))
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'wtyczka';
  let cel = path.join(katalogUzytkownika, bazowa);
  let n = 2;
  while (fs.existsSync(cel)) { cel = path.join(katalogUzytkownika, `${bazowa}-${n++}`); }

  try {
    fs.cpSync(zrodlo, cel, { recursive: true });
  } catch (blad) {
    return { ok: false, blad: 'Kopiowanie nie powiodlo sie: ' + blad.message };
  }
  const wpis = _rejestrujKatalog(cel, { wbudowane: false, wlaczone: true });
  await _zaladujDoSesji(wpis);
  _zapiszStan();
  if (!wpis.zaladowane) return { ok: false, blad: wpis.blad || 'Nie udalo sie zaladowac.', wpis: lista().find((x) => x.sciezka === cel) };
  return { ok: true, wpis: lista().find((x) => x.sciezka === cel) };
}

/**
 * Instaluje rozszerzenie z pliku `.zip` albo `.crx`. CRX to naglowek Cr24
 * plus zwykly ZIP - naglowek jest odcinany, bo Electron nie instaluje CRX.
 * Rozpakowanie idzie przez systemowe `unzip`; bez niego wraca jasny komunikat,
 * a nie milcząca porażka.
 */
async function zainstalujZPliku(sciezkaPliku) {
  const plik = String(sciezkaPliku || '');
  if (!plik || !fs.existsSync(plik) || !fs.statSync(plik).isFile()) {
    return { ok: false, blad: 'Wskazana ścieżka nie jest plikiem.' };
  }
  const tymczasowy = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-rozsz-'));
  let zip = plik;
  try {
    const dane = fs.readFileSync(plik);
    if (dane.length > 16 && dane.subarray(0, 4).toString('latin1') === 'Cr24') {
      // CRX3: wersja (4 B), dlugosc naglowka (4 B), naglowek, potem ZIP.
      const wersja = dane.readUInt32LE(4);
      let poczatek;
      if (wersja === 3) poczatek = 12 + dane.readUInt32LE(8);
      else poczatek = 16 + dane.readUInt32LE(8) + dane.readUInt32LE(12); // CRX2
      if (!(poczatek > 0 && poczatek < dane.length)) {
        return { ok: false, blad: 'Plik CRX ma nierozpoznany nagłówek.' };
      }
      zip = path.join(tymczasowy, 'pakiet.zip');
      fs.writeFileSync(zip, dane.subarray(poczatek));
    }
    const cel = path.join(tymczasowy, 'rozpakowane');
    fs.mkdirSync(cel, { recursive: true });
    const wynik = spawnSync('unzip', ['-qq', '-o', zip, '-d', cel], { timeout: 60000 });
    if (wynik.error && wynik.error.code === 'ENOENT') {
      return { ok: false, blad: 'Brak programu „unzip" - rozpakuj archiwum ręcznie'
        + ' i użyj „Załaduj rozpakowane".' };
    }
    if (wynik.status !== 0) {
      return { ok: false, blad: 'Rozpakowanie nie powiodło się (unzip: '
        + String(wynik.status) + ').' };
    }
    // Archiwa bywaja zapakowane z jednym katalogiem w korzeniu.
    let zrodlo = cel;
    if (!fs.existsSync(path.join(cel, 'manifest.json'))) {
      const wnetrze = _podkatalogi(cel);
      const zManifestem = wnetrze.find((k) => fs.existsSync(path.join(k, 'manifest.json')));
      if (zManifestem) zrodlo = zManifestem;
    }
    return await zaladujRozpakowane(zrodlo);
  } catch (blad) {
    return { ok: false, blad: 'Instalacja z pliku nie powiodła się: ' + blad.message };
  } finally {
    try { fs.rmSync(tymczasowy, { recursive: true, force: true }); } catch { /* katalog tymczasowy */ }
  }
}

module.exports = {
  inicjuj,
  zaladujStartowe,
  lista,
  adresStrony,
  stanWarstwy,
  wlacz,
  wylacz,
  usun,
  zaladujRozpakowane,
  zainstalujZPliku,
  // Zachowana zgodnosc wsteczna (stary punkt wejscia z main.js):
  zaladujWszystkie: zaladujStartowe,
};
