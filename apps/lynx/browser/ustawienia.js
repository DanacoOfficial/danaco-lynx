// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - ustawienia: magazyn JSON w userData, tylko znane klucze.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('ustawienia');

/** Wyszukiwarki omniboksu: klucz -> nazwa i wzorzec adresu. */
const WYSZUKIWARKI = {
  duckduckgo: { nazwa: 'DuckDuckGo', adres: 'https://duckduckgo.com/?q=' },
  google: { nazwa: 'Google', adres: 'https://www.google.com/search?q=' },
  bing: { nazwa: 'Bing', adres: 'https://www.bing.com/search?q=' },
  brave: { nazwa: 'Brave Search', adres: 'https://search.brave.com/search?q=' },
  startpage: { nazwa: 'Startpage', adres: 'https://www.startpage.com/sp/search?query=' },
  lex: { nazwa: 'Danaco LEX', adres: 'https://danaco-lex.pl/akty?q=' },
};

// Skroty omniboksu: "lex ustawa o VAT" idzie prosto do Danaco LEX.
const SKROTY_WYSZUKIWAREK = {
  dd: 'duckduckgo', ddg: 'duckduckgo', duckduckgo: 'duckduckgo',
  g: 'google', google: 'google',
  b: 'bing', bing: 'bing',
  br: 'brave', brave: 'brave',
  sp: 'startpage', startpage: 'startpage',
  lex: 'lex', l: 'lex',
};

/** Wyszukiwarki wlasne: klucz jest zarazem skrotem omniboksu, adres przedrostkiem. */
function _wlasne() {
  const lista = Array.isArray(dane.wyszukiwarkiWlasne) ? dane.wyszukiwarkiWlasne : [];
  const wynik = {};
  for (const w of lista) {
    if (!w || typeof w.klucz !== 'string' || typeof w.adres !== 'string') continue;
    const klucz = w.klucz.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10);
    if (!klucz || WYSZUKIWARKI[klucz]) continue;
    if (!/^https?:\/\//i.test(w.adres)) continue;
    wynik[klucz] = { nazwa: String(w.nazwa || klucz).slice(0, 40), adres: w.adres, wlasna: true };
  }
  return wynik;
}

/** Wszystkie wyszukiwarki: wbudowane plus wlasne Operatora. */
function wyszukiwarki() { return { ...WYSZUKIWARKI, ..._wlasne() }; }

/** Rozbija "lex fraza"; null, gdy to nie skrot. */
function rozpoznajSkrot(tekst) {
  const dopasowanie = /^([a-z]{1,10})\s+(\S.*)$/i.exec(String(tekst || ''));
  if (!dopasowanie) return null;
  const wprost = dopasowanie[1].toLowerCase();
  const wszystkie = wyszukiwarki();
  // Skrot wbudowany (dd, g, lex) albo klucz wyszukiwarki wlasnej.
  const klucz = SKROTY_WYSZUKIWAREK[wprost] || (wszystkie[wprost] ? wprost : null);
  if (!klucz || !wszystkie[klucz]) return null;
  return { klucz, nazwa: wszystkie[klucz].nazwa, adres: wszystkie[klucz].adres,
    fraza: dopasowanie[2] };
}

const DOMYSLNE = {
  // Rdzen Danaco AI (danaco-lynx-ai, cztery tory kont)
  aiUrl: 'ws://10.66.0.1:8791',
  aiUrlZapasowy: 'ws://127.0.0.1:8791',
  // Token operator-lynx wbudowany w pakiet (instalacja bezobslugowa).
  // Bez wartosci domyslnej: token to sekret, a pakiet wydania jest publiczny.
  // Zrodla tokenu opisuje `_token()` w ai-rdzen.js.
  aiToken: '',
  torDomyslny: 'core',
  aiKontekstDomyslnie: false,   // czy dolaczac tresc strony bez pytania
  // Zgoda na wyslanie tokenu jawnym ws:// do adresu SPOZA sieci prywatnej.
  // Petla lokalna i tunel WireGuard nie wymagaja tej zgody.
  aiTokenPoJawnymWs: false,

  // Rdzen e-Administratora - zgodnosc wsteczna
  rdzenUrl: 'ws://10.66.0.1:8790',
  rdzenUrlZapasowy: 'ws://127.0.0.1:8790',
  // Bez wartosci domyslnej: sekret nie jedzie w pakiecie wydania.
  rdzenToken: '',

  jezykRozpoznawania: 'pl-PL',  // Web Speech API (sterowanie glosem)

  // Stary most HTTP Huba: czyta go tylko ui/eadmin/lacznik.js, powloka nie.
  hubUrl: 'https://hub.danaco-core.pl',
  hubEndpointCzat: '/api/e-admin/czat',
  hubEndpointStatus: '/api/e-admin/status',

  // Omnibox i strona startowa
  wyszukiwarka: 'https://duckduckgo.com/?q=',
  wyszukiwarkaKlucz: 'duckduckgo',
  // Wyszukiwarki wlasne Operatora: [{klucz, nazwa, adres}].
  wyszukiwarkiWlasne: [],
  stronaStartowa: 'lynx://start',

  // Wyglad
  motyw: 'ciemny',              // 'ciemny' | 'jasny' | 'systemowy'
  gestoscInterfejsu: 'zwykla',  // 'zwykla' | 'zwarta'

  // Prywatnosc i bezpieczenstwo
  historiaWlaczona: true,
  paskaZakladek: true,
  tarczaWlaczona: true,
  tylkoHttps: false,            // wymuszanie https:// przy wejsciu na http
  czyscPrzyZamknieciu: false,   // kasowanie ciasteczek i pamieci przy wyjsciu

  // Pisownia (slownik Chromium)
  pisowniaWlaczona: true,
  pisowniaJezyki: 'pl',         // 'pl' | 'pl+en' | 'en'

  // Pobieranie
  katalogPobran: '',            // pusty = katalog systemowy
  pytajGdzieZapisac: false,     // okno zapisu przy kazdym pobraniu

  // Tryb czytnika - wyglad zapamietany miedzy artykulami
  czytnikSkala: '1',            // 0.8-1.6, krok 0.1
  czytnikKroj: 'bezszeryfowy',  // 'bezszeryfowy' | 'szeryfowy'
  czytnikSzerokosc: 'waska',    // 'waska' | 'szeroka'

  // Karty
  kartyPionowo: false,          // pasek kart jako kolumna z lewej
  przywracajSesje: true,        // odtworzenie kart po starcie
  uspianieKart: true,           // usypianie kart bezczynnych
  uspianieMinuty: '30',         // po ilu minutach bezczynnosci (5-240)
};

/** Klucze logiczne (reszta to lancuchy). */
const KLUCZE_LOGICZNE = new Set([
  'historiaWlaczona', 'paskaZakladek', 'tarczaWlaczona', 'tylkoHttps',
  'czyscPrzyZamknieciu', 'przywracajSesje', 'uspianieKart', 'kartyPionowo',
  'pytajGdzieZapisac', 'pisowniaWlaczona',
  'aiKontekstDomyslnie', 'aiTokenPoJawnymWs',
]);

/** Klucze o zamknietym zbiorze wartosci. */
const KLUCZE_WYLICZENIOWE = {
  motyw: ['ciemny', 'jasny', 'systemowy'],
  gestoscInterfejsu: ['zwykla', 'zwarta'],
  uspianieMinuty: ['5', '15', '30', '60', '120', '240'],
  czytnikKroj: ['bezszeryfowy', 'szeryfowy'],
  czytnikSzerokosc: ['waska', 'szeroka'],
  pisowniaJezyki: ['pl', 'pl+en', 'en'],
};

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
    dz.ostrzezenie('Nie udalo sie wczytac pliku, uzywam domyslnych:', blad.message);
    dane = { ...DOMYSLNE };
  }
}

function _utrwal() {
  if (!sciezkaPliku) return;
  const tmp = sciezkaPliku + '.tmp';
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(dane, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, sciezkaPliku);
  } catch (blad) {
    dz.ostrzezenie('Blad zapisu:', blad.message);
  }
}

function pobierz(klucz) { return dane[klucz]; }

/**
 * Przywraca wartosci domyslne. Token rdzenia AI i adresy uslug zostaja:
 * Operator wpisal je raz na stacje, a zerowanie ustawien wyglądu nie ma
 * prawa odciac przegladarki od rdzenia.
 */
function przywrocDomyslne() {
  const zachowane = {
    aiToken: dane.aiToken, rdzenToken: dane.rdzenToken,
    aiUrl: dane.aiUrl, aiUrlZapasowy: dane.aiUrlZapasowy, rdzenUrl: dane.rdzenUrl,
  };
  dane = { ...DOMYSLNE };
  for (const [klucz, wartosc] of Object.entries(zachowane)) {
    if (typeof wartosc === 'string' && wartosc) dane[klucz] = wartosc;
  }
  _utrwal();
  return pobierzWszystkie();
}
function pobierzWszystkie() { return { ...dane, _wyszukiwarki: wyszukiwarki() }; }

/** Zapisuje czesciowa aktualizacje - tylko znane klucze. */
function zapisz(czesc) {
  if (!czesc || typeof czesc !== 'object') return pobierzWszystkie();
  for (const klucz of Object.keys(DOMYSLNE)) {
    if (!(klucz in czesc)) continue;
    // Klucz wyszukiwarki ma wlasne sprawdzenie nizej - lista rosnie o wlasne.
    if (klucz === 'wyszukiwarkaKlucz') continue;
    if (KLUCZE_LOGICZNE.has(klucz)) {
      dane[klucz] = Boolean(czesc[klucz]);
    } else if (klucz === 'wyszukiwarkiWlasne') {
      if (Array.isArray(czesc[klucz])) {
        dane[klucz] = czesc[klucz]
          .filter((w) => w && typeof w.adres === 'string' && /^https?:\/\//i.test(w.adres))
          .map((w) => ({
            klucz: String(w.klucz || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 10),
            nazwa: String(w.nazwa || '').slice(0, 40),
            adres: String(w.adres).slice(0, 500),
          }))
          .filter((w) => w.klucz && !WYSZUKIWARKI[w.klucz])
          .slice(0, 20);
      }
    } else if (KLUCZE_WYLICZENIOWE[klucz]) {
      if (KLUCZE_WYLICZENIOWE[klucz].includes(czesc[klucz])) dane[klucz] = czesc[klucz];
    } else if (typeof czesc[klucz] === 'string') {
      dane[klucz] = czesc[klucz];
    }
  }
  // Wybor z listy pelnej nadpisuje adres; wlasny adres zostaje przy kluczu.
  if (typeof czesc.wyszukiwarkaKlucz === 'string') {
    const wszystkie = wyszukiwarki();
    if (wszystkie[czesc.wyszukiwarkaKlucz]) {
      dane.wyszukiwarkaKlucz = czesc.wyszukiwarkaKlucz;
      dane.wyszukiwarka = wszystkie[czesc.wyszukiwarkaKlucz].adres;
    }
  }
  _utrwal();
  return pobierzWszystkie();
}

/**
 * Jezyki slownika dla Chromium wg ustawienia. Pusty spis = pisownia
 * wylaczona: Chromium nie pobiera wtedy zadnego slownika, a to on decyduje
 * o pobraniu - stad jawne ustawienie zamiast domyslnego `en-US`.
 */
function jezykiPisowni() {
  if (!pobierz('pisowniaWlaczona')) return [];
  const wybor = String(pobierz('pisowniaJezyki') || 'pl');
  if (wybor === 'en') return ['en-US'];
  if (wybor === 'pl+en') return ['pl', 'en-US'];
  return ['pl'];
}

module.exports = { inicjuj, pobierz, jezykiPisowni, pobierzWszystkie, zapisz, przywrocDomyslne, DOMYSLNE, WYSZUKIWARKI,
  wyszukiwarki,
  SKROTY_WYSZUKIWAREK, rozpoznajSkrot };
