// =============================================================================
// Danaco Lynx - ustawienia aplikacji (proces glowny)
// Prosty magazyn JSON w katalogu userData uzytkownika.
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DOMYSLNE = {
  // Panel E-Administratora - RDZEN danaco-eadmin-core (model M1, WebSocket).
  rdzenUrl: 'ws://10.66.0.1:8790',        // glowny adres (WireGuard)
  rdzenUrlZapasowy: 'ws://127.0.0.1:8790', // fallback lokalny
  // Prekonfiguracja wydania wewnętrznego (2026-07-30, decyzja Operatora:
  // instalacja bezobsługowa): token klienta operator-lynx wbudowany w pakiet.
  rdzenToken: '***USUNIETO-P11***',
  jezykRozpoznawania: 'pl-PL',             // Web Speech API (sterowanie glosem)
  // Panel E-Administratora / Danaco Hub (stary most HTTP - zachowany na zgodnosc)
  hubUrl: 'https://hub.danaco-core.pl',
  hubEndpointCzat: '/api/e-admin/czat',
  hubEndpointStatus: '/api/e-admin/status',
  // Omnibox
  wyszukiwarka: 'https://duckduckgo.com/?q=',
  // Wyglad: na razie jedyny motyw to 'ciemny' (granatowo-zloty Danaco);
  // klucz istnieje z mysla o przyszlym motywie jasnym.
  motyw: 'ciemny',
  // Prywatnosc
  historiaWlaczona: true,   // czy zapisywac historie przegladania
  paskaZakladek: true,      // czy pokazywac pasek zakladek w powloce UI
};

// Klucze o wartosci logicznej (reszta to lancuchy znakow).
const KLUCZE_LOGICZNE = new Set(['historiaWlaczona', 'paskaZakladek']);

let sciezkaPliku = null;
let dane = { ...DOMYSLNE };

function inicjuj(katalogUserData) {
  sciezkaPliku = path.join(katalogUserData, 'ustawienia.json');
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const wczytane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      dane = { ...DOMYSLNE, ...wczytane };
    }
  } catch (blad) {
    console.warn('[ustawienia] Nie udalo sie wczytac pliku, uzywam domyslnych:', blad.message);
    dane = { ...DOMYSLNE };
  }
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(sciezkaPliku, JSON.stringify(dane, null, 2), 'utf8');
  } catch (blad) {
    console.warn('[ustawienia] Blad zapisu:', blad.message);
  }
}

function pobierz(klucz) { return dane[klucz]; }
function pobierzWszystkie() { return { ...dane }; }

/** Zapisuje czesciowa aktualizacje (tylko znane klucze). */
function zapisz(czesc) {
  if (!czesc || typeof czesc !== 'object') return pobierzWszystkie();
  for (const klucz of Object.keys(DOMYSLNE)) {
    if (!(klucz in czesc)) continue;
    if (KLUCZE_LOGICZNE.has(klucz)) {
      dane[klucz] = Boolean(czesc[klucz]);
    } else if (typeof czesc[klucz] === 'string') {
      dane[klucz] = czesc[klucz];
    }
  }
  _utrwal();
  return pobierzWszystkie();
}

module.exports = { inicjuj, pobierz, pobierzWszystkie, zapisz, DOMYSLNE };
