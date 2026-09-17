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

/** Rozbija "lex fraza"; null, gdy to nie skrot. */
function rozpoznajSkrot(tekst) {
  const dopasowanie = /^([a-z]{1,10})\s+(\S.*)$/i.exec(String(tekst || ''));
  if (!dopasowanie) return null;
  const klucz = SKROTY_WYSZUKIWAREK[dopasowanie[1].toLowerCase()];
  if (!klucz) return null;
  return { klucz, nazwa: WYSZUKIWARKI[klucz].nazwa, adres: WYSZUKIWARKI[klucz].adres, fraza: dopasowanie[2] };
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

  // Karty
  kartyPionowo: false,          // pasek kart jako kolumna z lewej
  przywracajSesje: true,        // odtworzenie kart po starcie
  uspianieKart: true,           // usypianie kart bezczynnych
};

/** Klucze logiczne (reszta to lancuchy). */
const KLUCZE_LOGICZNE = new Set([
  'historiaWlaczona', 'paskaZakladek', 'tarczaWlaczona', 'tylkoHttps',
  'czyscPrzyZamknieciu', 'przywracajSesje', 'uspianieKart', 'kartyPionowo',
  'aiKontekstDomyslnie',
]);

/** Klucze o zamknietym zbiorze wartosci. */
const KLUCZE_WYLICZENIOWE = {
  motyw: ['ciemny', 'jasny', 'systemowy'],
  gestoscInterfejsu: ['zwykla', 'zwarta'],
  wyszukiwarkaKlucz: Object.keys(WYSZUKIWARKI),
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
function pobierzWszystkie() { return { ...dane, _wyszukiwarki: WYSZUKIWARKI }; }

/** Zapisuje czesciowa aktualizacje - tylko znane klucze. */
function zapisz(czesc) {
  if (!czesc || typeof czesc !== 'object') return pobierzWszystkie();
  for (const klucz of Object.keys(DOMYSLNE)) {
    if (!(klucz in czesc)) continue;
    if (KLUCZE_LOGICZNE.has(klucz)) {
      dane[klucz] = Boolean(czesc[klucz]);
    } else if (KLUCZE_WYLICZENIOWE[klucz]) {
      if (KLUCZE_WYLICZENIOWE[klucz].includes(czesc[klucz])) dane[klucz] = czesc[klucz];
    } else if (typeof czesc[klucz] === 'string') {
      dane[klucz] = czesc[klucz];
    }
  }
  // Wybor z listy nadpisuje adres; wlasny adres zostaje przy tym samym kluczu.
  if (typeof czesc.wyszukiwarkaKlucz === 'string' && WYSZUKIWARKI[czesc.wyszukiwarkaKlucz]) {
    dane.wyszukiwarka = WYSZUKIWARKI[czesc.wyszukiwarkaKlucz].adres;
  }
  _utrwal();
  return pobierzWszystkie();
}

module.exports = { inicjuj, pobierz, pobierzWszystkie, zapisz, DOMYSLNE, WYSZUKIWARKI,
  SKROTY_WYSZUKIWAREK, rozpoznajSkrot };
