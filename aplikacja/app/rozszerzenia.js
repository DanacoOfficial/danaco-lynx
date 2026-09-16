// =============================================================================
// Danaco Lynx - obsluga rozszerzen Chrome (proces glowny)
//
// Pelny menedzer wtyczek Manifest V3 (i w miare mozliwosci MV2):
//  - ladowanie rozpakowanych rozszerzen z app/rozszerzenia/ (WBUDOWANE) oraz
//    z katalogu uzytkownika userData/rozszerzenia/ (dograne "z rozpakowania"),
//  - wlaczanie/wylaczanie z trwaloscia stanu (userData/rozszerzenia.json),
//  - usuwanie (z sesji + kasowanie katalogu dla wtyczek uzytkownika),
//  - listowanie z detalami uprawnien (do strony lynx://rozszerzenia).
//
// Strategia dwutorowa dla API chrome.*:
//  1. Jesli dostepny jest pakiet 'electron-chrome-extensions' - probujemy go
//     zainicjowac (pelniejsza obsluga chrome.tabs/windows/browserAction).
//     UWAGA LICENCYJNA: od v4 pakiet wymaga klucza licencyjnego dla uzytku
//     komercyjnego (pole `license`). Bez waznej licencji warstwa sie NIE
//     uaktywnia - wtedy pozostaje tor natywny (patrz nizej), co jest w pelni
//     wystarczajace dla content scripts / service workerow / declarativeNetRequest.
//  2. Natywne session.extensions.loadExtension() (Electron >= 35) - podstawowy,
//     bezlicencyjny tor ladowania kazdego rozpakowanego rozszerzenia.
//
// OGRANICZENIA (szczegoly w dokumentacja/ARCHITEKTURA.md):
//  - Brak Chrome Web Store: instalacja wylacznie przez rozpakowanie (CRX -> ZIP)
//    i wskazanie katalogu ("Zaladuj rozpakowane").
//  - Manifest V3 wspierany czesciowo (service workery, content scripts,
//    chrome.storage, declarativeNetRequest - tak; chrome.identity, gcm, sync,
//    enterprise policies - nie).
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { session } = require('electron');

let ChromeExtensions = null;
try {
  // Opcjonalny modul rozszerzajacy API chrome.* (moze byc niezainstalowany
  // lub odmowic startu bez licencji - lapiemy to nizej).
  ({ ElectronChromeExtensions: ChromeExtensions } = require('electron-chrome-extensions'));
} catch {
  ChromeExtensions = null;
}

/** @type {any} */ let instancjaChrome = null;
let warstwaChromeAktywna = false;

// --- Stan trwaly -------------------------------------------------------------
let sciezkaStanu = null;          // userData/rozszerzenia.json
let katalogUzytkownika = null;    // userData/rozszerzenia/  (wtyczki "dograne")
let katalogWbudowany = null;      // app/rozszerzenia/       (wtyczki firmowe)

/**
 * Rejestr wpisow, kluczowany sciezka katalogu rozszerzenia.
 * @type {Map<string, {
 *   sciezka: string, wlaczone: boolean, wbudowane: boolean,
 *   id: string|null, nazwa: string, wersja: string,
 *   manifest: any, zaladowane: boolean, blad: string|null
 * }>}
 */
const wpisy = new Map();

/** Klucz logu bledu zapisu, by nie spamowac konsoli. */
function _log(poziom, ...a) { console[poziom]('[rozszerzenia]', ...a); }

// -----------------------------------------------------------------------------
// Trwalosc stanu wlaczenia (userData/rozszerzenia.json).
// Format: { "<sciezka>": { "wlaczone": bool } }
// -----------------------------------------------------------------------------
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

/**
 * Inicjalizacja modulu - wywolac po app.ready, przed zaladujStartowe().
 * @param {string} userData katalog danych uzytkownika (app.getPath('userData'))
 * @param {string} katalogWbudowanychRozszerzen sciezka do app/rozszerzenia/
 */
function inicjuj(userData, katalogWbudowanychRozszerzen) {
  sciezkaStanu = path.join(userData, 'rozszerzenia.json');
  katalogUzytkownika = path.join(userData, 'rozszerzenia');
  katalogWbudowany = katalogWbudowanychRozszerzen;
  try { fs.mkdirSync(katalogUzytkownika, { recursive: true }); } catch { /* ignore */ }
}

// -----------------------------------------------------------------------------
// Odczyt manifestu (dla listy - dziala takze dla wtyczek wylaczonych).
// -----------------------------------------------------------------------------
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

// -----------------------------------------------------------------------------
// Natywne ladowanie/odladowanie pojedynczego rozszerzenia w sesji domyslnej.
// -----------------------------------------------------------------------------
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

// -----------------------------------------------------------------------------
// Skanowanie katalogow i ladowanie startowe.
// -----------------------------------------------------------------------------
function _podkatalogi(katalog) {
  try {
    return fs.readdirSync(katalog, { withFileTypes: true })
      .filter((w) => w.isDirectory())
      .map((w) => path.join(katalog, w.name));
  } catch {
    return [];
  }
}

/**
 * Rejestruje wszystkie wtyczki (wbudowane + uzytkownika + zapamietane sciezki)
 * i laduje do sesji te oznaczone jako wlaczone. Uruchamia (o ile mozliwe)
 * warstwe electron-chrome-extensions.
 * @returns {Promise<{zaladowane: string[], bledy: {katalog: string, blad: string}[]}>}
 */
async function zaladujStartowe() {
  const stan = _wczytajStan();

  // Warstwa opcjonalna chrome.* (nie blokuje toru natywnego).
  if (ChromeExtensions && !instancjaChrome) {
    try {
      instancjaChrome = new ChromeExtensions({
        // Decyzja licencyjna Operatora (2026-07-30, tablica z3): GPL-3.0 —
        // Lynx uzytkowany WYLACZNIE wewnatrz holdingu Danaco (bez dystrybucji
        // na zewnatrz); szczegoly: DECYZJA-LICENCJA-ECE.md.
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

  // 1) Wbudowane firmowe rozszerzenia (app/rozszerzenia/*).
  for (const sciezka of _podkatalogi(katalogWbudowany || '')) {
    const zapis = stan[sciezka];
    _rejestrujKatalog(sciezka, { wbudowane: true, wlaczone: zapis ? zapis.wlaczone : true });
  }
  // 2) Rozszerzenia uzytkownika (userData/rozszerzenia/*).
  for (const sciezka of _podkatalogi(katalogUzytkownika || '')) {
    const zapis = stan[sciezka];
    _rejestrujKatalog(sciezka, { wbudowane: false, wlaczone: zapis ? zapis.wlaczone : true });
  }
  // 3) Zapamietane sciezki spoza powyzszych katalogow (ladowane "w miejscu").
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

// -----------------------------------------------------------------------------
// API menedzera (uzywane przez IPC / strone lynx://rozszerzenia).
// -----------------------------------------------------------------------------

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

/**
 * Usuwa wpis. Dla wtyczek uzytkownika kasuje tez katalog na dysku.
 * Wbudowanych nie kasujemy z dysku - jedynie wylaczamy trwale.
 */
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
  if (wUzytkownika) {
    try { fs.rmSync(w.sciezka, { recursive: true, force: true }); } catch (blad) {
      _log('warn', 'Nie udalo sie skasowac katalogu:', blad.message);
    }
  }
  wpisy.delete(w.sciezka);
  _zapiszStan();
  return true;
}

/**
 * Instaluje rozszerzenie z rozpakowanego katalogu (wybor uzytkownika).
 * Kopiuje katalog do userData/rozszerzenia/<nazwa>/ (trwalosc, izolacja od
 * lokalizacji zrodlowej), rejestruje i laduje.
 * @param {string} zrodlo sciezka do rozpakowanego katalogu z manifest.json
 * @returns {Promise<{ok: boolean, blad?: string, wpis?: object}>}
 */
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

module.exports = {
  inicjuj,
  zaladujStartowe,
  lista,
  stanWarstwy,
  wlacz,
  wylacz,
  usun,
  zaladujRozpakowane,
  // Zachowana zgodnosc wsteczna (stary punkt wejscia z main.js):
  zaladujWszystkie: zaladujStartowe,
};
