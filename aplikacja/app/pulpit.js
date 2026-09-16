// Danaco Lynx - dane widzetow pulpitu (pogoda, skrzynka).
// Strony lynx:// maja CSP bez polaczen wychodzacych, wiec po dane z sieci
// chodzi proces glowny i oddaje stronie gotowy wynik.
'use strict';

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

function _pobierzJson(url, czasNaOdpowiedz) {
  return new Promise((rozwiaz, odrzuc) => {
    let zakonczone = false;
    const budzik = setTimeout(() => {
      if (zakonczone) return;
      zakonczone = true;
      odrzuc(new Error('przekroczony czas'));
    }, czasNaOdpowiedz || LIMIT_MS);
    try {
      const zadanie = net.request({ method: 'GET', url });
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
      + '&latitude=' + punkt.latitude + '&longitude=' + punkt.longitude);
    const teraz2 = prognoza && prognoza.current ? prognoza.current : null;
    if (!teraz2) return { ok: false, blad: 'Usługa pogodowa nie odpowiedziała danymi.' };

    const dane = {
      ok: true,
      miasto: punkt.name + (punkt.admin1 ? ', ' + punkt.admin1 : ''),
      temperatura: Math.round(Number(teraz2.temperature_2m)),
      wiatr: Math.round(Number(teraz2.wind_speed_10m)),
      opis: OPISY[Number(teraz2.weather_code)] || 'brak opisu',
    };
    if (teraz) pamiecPogody.set(nazwa.toLowerCase(), { czas: teraz, dane });
    return dane;
  } catch (blad) {
    dz.ostrzezenie('pogoda niedostepna:', blad.message);
    return { ok: false, blad: 'Pogoda niedostępna: ' + blad.message };
  }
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
  try {
    const dane = await _pobierzJson(url);
    const liczba = Number(dane.nieprzeczytane != null ? dane.nieprzeczytane : dane.unread);
    if (!Number.isFinite(liczba)) return { ok: false, blad: 'Źródło nie podało pola „nieprzeczytane”.' };
    return { ok: true, nieprzeczytane: liczba, tytul: String(dane.tytul || dane.title || '') };
  } catch (blad) {
    return { ok: false, blad: 'Skrzynka nie odpowiada: ' + blad.message };
  }
}

module.exports = { pogoda, poczta };
