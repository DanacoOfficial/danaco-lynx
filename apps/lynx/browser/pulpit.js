// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - dane widzetow pulpitu (pogoda, skrzynka).
// Strony lynx:// maja CSP bez polaczen wychodzacych, wiec po dane z sieci
// chodzi proces glowny i oddaje stronie gotowy wynik.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { net } = require('electron');
const { dziennik } = require('./dziennik');

const dz = dziennik('pulpit');

/** Ile trzymamy odpowiedz pogody, zanim zapytamy uslugę ponownie. */
const WAZNOSC_POGODY_MS = 15 * 60 * 1000;
const LIMIT_MS = 6000;

/** @type {Map<string, {czas:number, dane:object}>} */
const pamiecPogody = new Map();

/** Opisy kodow pogody open-meteo (WMO) po polsku. */
const OPISY = {
  0: 'bezchmurnie', 1: 'prawie bezchmurnie', 2: 'częściowe zachmurzenie', 3: 'pochmurno',
  45: 'mgła', 48: 'mgła osadzająca szron', 51: 'mżawka', 53: 'mżawka', 55: 'gęsta mżawka',
  61: 'słaby deszcz', 63: 'deszcz', 65: 'ulewa', 66: 'marznący deszcz', 67: 'marznąca ulewa',
  71: 'słaby śnieg', 73: 'śnieg', 75: 'śnieżyca', 77: 'krupy śnieżne',
  80: 'przelotny deszcz', 81: 'przelotny deszcz', 82: 'nawalny deszcz',
  85: 'przelotny śnieg', 86: 'przelotny śnieg', 95: 'burza', 96: 'burza z gradem', 99: 'burza z gradem',
};

/** Katalog profilu konta - stad bierzemy token do chronionej skrzynki. */
let katalogDanych = null;

function inicjuj(katalog) { katalogDanych = katalog || null; }

/**
 * Token do zrodla poczty, jesli Operator go polozyl: plik `poczta-token`
 * w katalogu konta. Trzymamy go poza ustawieniami, bo plik ustawien wedruje
 * przy przenoszeniu profilu, a sekret nie ma prawa z nim jechac.
 */
function _tokenPoczty() {
  if (!katalogDanych) return '';
  try {
    return fs.readFileSync(path.join(katalogDanych, 'poczta-token'), 'utf8').trim();
  } catch {
    return '';
  }
}

function _pobierzJson(url, czasNaOdpowiedz, naglowki) {
  return new Promise((rozwiaz, odrzuc) => {
    let zakonczone = false;
    const budzik = setTimeout(() => {
      if (zakonczone) return;
      zakonczone = true;
      odrzuc(new Error('przekroczony czas'));
    }, czasNaOdpowiedz || LIMIT_MS);
    try {
      const zadanie = net.request({ method: 'GET', url });
      for (const [nazwa, wartosc] of Object.entries(naglowki || {})) {
        zadanie.setHeader(nazwa, wartosc);
      }
      zadanie.on('response', (odp) => {
        const czesci = [];
        odp.on('data', (c) => czesci.push(c));
        odp.on('end', () => {
          clearTimeout(budzik);
          if (zakonczone) return;
          zakonczone = true;
          try { rozwiaz(JSON.parse(Buffer.concat(czesci).toString('utf8'))); }
          catch (blad) { odrzuc(blad); }
        });
      });
      zadanie.on('error', (blad) => {
        clearTimeout(budzik);
        if (!zakonczone) { zakonczone = true; odrzuc(blad); }
      });
      zadanie.end();
    } catch (blad) {
      clearTimeout(budzik);
      if (!zakonczone) { zakonczone = true; odrzuc(blad); }
    }
  });
}

/**
 * Pogoda dla miasta. Zrodlo: open-meteo (bez klucza i bez identyfikatora
 * uzytkownika) - zapytanie zawiera wylacznie nazwe miasta z ustawien konta.
 */
async function pogoda(miasto, terazMs) {
  const nazwa = String(miasto || '').trim() || 'Warszawa';
  const teraz = Number(terazMs) || 0;
  const zapamietane = pamiecPogody.get(nazwa.toLowerCase());
  if (zapamietane && teraz && teraz - zapamietane.czas < WAZNOSC_POGODY_MS) {
    return { ...zapamietane.dane, zPamieci: true };
  }
  try {
    const geo = await _pobierzJson(
      'https://geocoding-api.open-meteo.com/v1/search?count=1&language=pl&name='
      + encodeURIComponent(nazwa));
    const punkt = geo && Array.isArray(geo.results) ? geo.results[0] : null;
    if (!punkt) return { ok: false, blad: 'Nie znaleziono miasta „' + nazwa + '”.' };

    const prognoza = await _pobierzJson(
      'https://api.open-meteo.com/v1/forecast?current=temperature_2m,weather_code,wind_speed_10m'
      + '&hourly=temperature_2m,weather_code&forecast_days=1'
      + '&latitude=' + punkt.latitude + '&longitude=' + punkt.longitude);
    const teraz2 = prognoza && prognoza.current ? prognoza.current : null;
    if (!teraz2) return { ok: false, blad: 'Usługa pogodowa nie odpowiedziała danymi.' };

    const dane = {
      ok: true,
      miasto: punkt.name + (punkt.admin1 ? ', ' + punkt.admin1 : ''),
      temperatura: Math.round(Number(teraz2.temperature_2m)),
      wiatr: Math.round(Number(teraz2.wind_speed_10m)),
      opis: OPISY[Number(teraz2.weather_code)] || 'brak opisu',
      godziny: _godziny(prognoza, teraz2.time),
    };
    if (teraz) pamiecPogody.set(nazwa.toLowerCase(), { czas: teraz, dane });
    return dane;
  } catch (blad) {
    dz.ostrzezenie('pogoda niedostepna:', blad.message);
    return { ok: false, blad: 'Pogoda niedostępna: ' + blad.message };
  }
}

/** Ile najblizszych godzin pokazuje kafel pogody. */
const LICZBA_GODZIN = 4;

/**
 * Najblizsze godziny prognozy, poczawszy od godziny biezacego pomiaru.
 * Zle zrodlo nie ma prawa wysypac kafla, wiec kazda pozycja jest sprawdzona,
 * a brak danych oznacza pusta liste, nie wyjatek.
 */
function _godziny(prognoza, czasTeraz) {
  const h = prognoza && prognoza.hourly;
  if (!h || !Array.isArray(h.time) || !Array.isArray(h.temperature_2m)) return [];
  let od = h.time.indexOf(String(czasTeraz || ''));
  if (od < 0) od = 0;
  const wynik = [];
  for (let i = od + 1; i < h.time.length && wynik.length < LICZBA_GODZIN; i += 1) {
    const stopnie = Number(h.temperature_2m[i]);
    if (!Number.isFinite(stopnie)) continue;
    wynik.push({
      godzina: String(h.time[i]).slice(11, 16),
      temperatura: Math.round(stopnie),
      opis: OPISY[Number(h.weather_code && h.weather_code[i])] || '',
    });
  }
  return wynik;
}

/**
 * Skrzynka pocztowa: liczba nieprzeczytanych z wlasnego adresu JSON.
 * Adres podaje operator w personalizacji konta; pusty oznacza sam kafel
 * z wejsciem do skrzynki, bez odpytywania czegokolwiek.
 */
async function poczta(adresJson) {
  const url = String(adresJson || '').trim();
  if (!url) return { ok: false, brakZrodla: true };
  if (!/^https?:\/\//i.test(url)) return { ok: false, blad: 'Adres źródła poczty musi być http(s).' };
  const token = _tokenPoczty();
  const naglowki = token ? { Authorization: 'Bearer ' + token } : null;
  try {
    const dane = await _pobierzJson(url, 0, naglowki);
    const liczba = Number(dane.nieprzeczytane != null ? dane.nieprzeczytane : dane.unread);
    const wiadomosci = _wiadomosci(dane);
    if (!Number.isFinite(liczba) && !wiadomosci.length) {
      return { ok: false, blad: 'Źródło nie podało pola „nieprzeczytane” ani listy wiadomości.' };
    }
    return {
      ok: true,
      nieprzeczytane: Number.isFinite(liczba) ? liczba : wiadomosci.length,
      tytul: String(dane.tytul || dane.title || ''),
      wiadomosci,
      adresSkrzynki: /^https?:\/\//i.test(String(dane.skrzynka || dane.mailbox || ''))
        ? String(dane.skrzynka || dane.mailbox) : '',
    };
  } catch (blad) {
    return { ok: false, blad: 'Skrzynka nie odpowiada: ' + blad.message };
  }
}

/** Ile wiadomosci pokazuje podglad skrzynki na pulpicie. */
const LIMIT_WIADOMOSCI = 5;

/**
 * Lista wiadomosci ze zrodla: `wiadomosci` albo `messages`, kazda z nadawca,
 * tematem i data. Tresci nie bierzemy - podglad ma byc naglowkiem, nie klientem
 * poczty. Pola skracamy, zeby zle zrodlo nie wysypalo kafla dluga linia.
 */
function _wiadomosci(dane) {
  const zrodlo = Array.isArray(dane.wiadomosci) ? dane.wiadomosci
    : (Array.isArray(dane.messages) ? dane.messages : []);
  return zrodlo.slice(0, LIMIT_WIADOMOSCI).map((w) => ({
    nadawca: String(w.nadawca || w.from || '').slice(0, 120),
    temat: String(w.temat || w.subject || '(bez tematu)').slice(0, 160),
    data: String(w.data || w.date || '').slice(0, 40),
    nieprzeczytana: w.nieprzeczytana != null ? Boolean(w.nieprzeczytana)
      : (w.unread != null ? Boolean(w.unread) : true),
    // Adres wiadomosci przepuszczamy tylko jako http(s): podglad otwiera go
    // w karcie, a zrodlo poczty nie ma prawa podstawic tam innego schematu.
    adres: /^https?:\/\//i.test(String(w.adres || w.url || '')) ? String(w.adres || w.url) : '',
  }));
}

/** Ile wydarzen pokazuje kafel kalendarza. */
const LIMIT_WYDARZEN = 5;

/**
 * Kalendarz: najblizsze wydarzenia z wlasnego adresu JSON, tak samo jak
 * skrzynka. Zrodlo jest obce, wiec kazde pole jest przyciete, a adres
 * wydarzenia przepuszczamy tylko jako http(s).
 */
function _wydarzenia(dane) {
  const zrodlo = Array.isArray(dane.wydarzenia) ? dane.wydarzenia
    : (Array.isArray(dane.events) ? dane.events : []);
  return zrodlo.slice(0, LIMIT_WYDARZEN).map((w) => ({
    kiedy: String(w.kiedy || w.when || w.start || '').slice(0, 40),
    tytul: String(w.tytul || w.title || '(bez tytułu)').slice(0, 160),
    miejsce: String(w.miejsce || w.location || '').slice(0, 120),
    adres: /^https?:\/\//i.test(String(w.adres || w.url || '')) ? String(w.adres || w.url) : '',
  }));
}

async function kalendarz(adresJson) {
  const url = String(adresJson || '').trim();
  if (!url) return { ok: false, brakZrodla: true };
  if (!/^https?:\/\//i.test(url)) return { ok: false, blad: 'Adres źródła kalendarza musi być http(s).' };
  const token = _tokenPoczty();
  const naglowki = token ? { Authorization: 'Bearer ' + token } : null;
  try {
    const dane = await _pobierzJson(url, 0, naglowki);
    const wydarzenia = _wydarzenia(dane);
    if (!wydarzenia.length) return { ok: false, blad: 'Źródło nie podało listy wydarzeń.' };
    return {
      ok: true,
      wydarzenia,
      tytul: String(dane.tytul || dane.title || '').slice(0, 120),
      adresKalendarza: /^https?:\/\//i.test(String(dane.kalendarz || dane.calendar || ''))
        ? String(dane.kalendarz || dane.calendar) : '',
    };
  } catch (blad) {
    return { ok: false, blad: 'Kalendarz nie odpowiada: ' + blad.message };
  }
}

module.exports = { inicjuj, pogoda, poczta, kalendarz, wydarzeniaZeZrodla: _wydarzenia, godzinyZPrognozy: _godziny, wiadomosciZeZrodla: _wiadomosci };
