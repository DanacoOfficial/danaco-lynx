// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - tarcza prywatnosci: blokowanie zadan do znanych domen
// sledzacych i reklamowych na poziomie sesji.
// Dopasowanie po nazwie domeny, nie pelny silnik regul - uzasadnienie
// w dokumentacja/ARCHITEKTURA.md, sekcja 4.

'use strict';

const { net } = require('electron');

const { Magazyn } = require('./magazyn');
const { dziennik } = require('./dziennik');

const dz = dziennik('tarcza');

/** Gorny limit domen z jednej subskrypcji - zapora na zle zrodlo. */
const LIMIT_SUBSKRYPCJI = 200000;
const LIMIT_POBIERANIA_MS = 20000;

/** Wbudowana lista domen sledzacych i reklamowych (dopasowanie po sufiksie). */
const DOMENY_WBUDOWANE = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
  'google-analytics.com', 'analytics.google.com', 'googletagmanager.com',
  'googletagservices.com', 'adservice.google.com',
  'facebook.net', 'connect.facebook.net', 'graph.facebook.com',
  'scorecardresearch.com', 'quantserve.com', 'quantcast.com',
  'hotjar.com', 'hotjar.io', 'mouseflow.com', 'fullstory.com',
  'segment.com', 'segment.io', 'mixpanel.com', 'amplitude.com',
  'branch.io', 'appsflyer.com', 'adjust.com', 'kochava.com',
  'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com',
  'adnxs.com', 'rubiconproject.com', 'pubmatic.com', 'openx.net',
  'casalemedia.com', 'sharethrough.com', 'smartadserver.com',
  'yieldmo.com', 'indexww.com', 'bidswitch.net', '3lift.com',
  'onetrust.com', 'cookielaw.org', 'trustarc.com',
  'newrelic.com', 'nr-data.net', 'bugsnag.com',
  'clarity.ms', 'bat.bing.com', 'ads.linkedin.com',
  'ads-twitter.com', 'analytics.twitter.com', 't.co',
  'gemius.pl', 'hit.gemius.pl', 'wcm.pl', 'adocean.pl',
];

const magazyn = new Magazyn('tarcza.json', {
  wlaczona: true,
  domenyWlasne: [],
  witrynyWylaczone: [],
  // Licznik trwaly: ile zadan tarcza zatrzymala od instalacji i od kiedy.
  // Dotad liczniki zylo tylko w pamieci procesu, wiec restart zerowal
  // dorobek tarczy i nie bylo z czego zrobic bilansu (audyt 16.09.2026).
  zablokowaneRazem: 0,
  zablokowaneOd: 0,
  domenyLacznie: {},
  // Subskrypcja listy domen: adres zrodla, domeny z ostatniego pobrania i czas.
  // Sama lista wbudowana starzeje sie razem z wydaniem (audyt 16.09.2026).
  zrodloListy: '',
  domenyZrodla: [],
  zrodloCzas: 0,
});

/** Licznik zablokowanych zadan per host strony (pamiec procesu, nie plik). */
const licznik = new Map();
/** Ile witryn trzymamy w liczniku i ile domen w bilansie trwalym. */
const MAKS_WITRYN = 50;
const MAKS_DOMEN_LACZNIE = 500;
let zbiorDomen = new Set();

function inicjuj(katalogUserData) {
  magazyn.inicjuj(katalogUserData);
  _przelicz();
}

function _przelicz() {
  zbiorDomen = new Set([...DOMENY_WBUDOWANE, ...(magazyn.dane.domenyZrodla || []),
    ...magazyn.dane.domenyWlasne]);
}

/** Host zadania pasuje do listy, gdy jest rowny domenie albo jej poddomena. */
function _pasuje(host) {
  // Sprawdzamy kolejne sufiksy hosta zamiast przechodzic cala liste domen:
  // koszt zalezy od liczby etykiet nazwy, a nie od rozmiaru listy blokad.
  let h = String(host || '').toLowerCase();
  while (h) {
    if (zbiorDomen.has(h)) return true;
    const kropka = h.indexOf('.');
    if (kropka < 0) return false;
    h = h.slice(kropka + 1);
  }
  return false;
}

function _hostZUrl(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

/** Czy tarcza dziala na tej witrynie (globalny przelacznik + wyjatki per witryna). */
function czyAktywna(hostStrony) {
  if (!magazyn.dane.wlaczona) return false;
  return !magazyn.dane.witrynyWylaczone.includes(String(hostStrony || '').toLowerCase());
}

/**
 * Podpina filtr do sesji. Zadanie pierwszej strony (typ 'mainFrame') nigdy nie
 * jest blokowane - inaczej wpisanie adresu z listy uniemozliwiloby wejscie
 * na strone wprost i uzytkownik nie mialby jak tego cofnac.
 */
function podepnijSesje(sesja) {
  sesja.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (szczegoly, oddzwon) => {
    if (szczegoly.resourceType === 'mainFrame') { oddzwon({ cancel: false }); return; }

    const hostZadania = _hostZUrl(szczegoly.url);
    if (!hostZadania || !_pasuje(hostZadania)) { oddzwon({ cancel: false }); return; }

    const hostStrony = _hostZUrl(szczegoly.referrer || '');
    if (hostStrony && !czyAktywna(hostStrony)) { oddzwon({ cancel: false }); return; }
    if (!magazyn.dane.wlaczona) { oddzwon({ cancel: false }); return; }

    const klucz = hostStrony || 'nieznana';
    // Bilans sluzy biezacemu przegladaniu, wiec najstarsze witryny wypadaja -
    // inaczej mapa rosla przez cala prace programu (audyt 17.09.2026).
    if (!licznik.has(klucz) && licznik.size >= MAKS_WITRYN) {
      licznik.delete(licznik.keys().next().value);
    }
    const wpis = licznik.get(klucz) || { razem: 0, domeny: {} };
    wpis.razem += 1;
    wpis.domeny[hostZadania] = (wpis.domeny[hostZadania] || 0) + 1;
    licznik.set(klucz, wpis);

    // Bilans trwaly. Zapis jest odlozony (co 30 s), bo zadan blokowanych
    // bywa kilkaset na minute, a kazde z nich nie ma prawa dotykac dysku.
    magazyn.dane.zablokowaneRazem = (magazyn.dane.zablokowaneRazem || 0) + 1;
    if (!magazyn.dane.zablokowaneOd) magazyn.dane.zablokowaneOd = Date.now();
    const lacznie = magazyn.dane.domenyLacznie || (magazyn.dane.domenyLacznie = {});
    lacznie[hostZadania] = (lacznie[hostZadania] || 0) + 1;
    _zaplanujZapis();

    oddzwon({ cancel: true });
  });
}

/** Przycina bilans trwaly do najczestszych domen - plik nie moze rosnac bez konca. */
function _przytnijLacznie() {
  const lacznie = magazyn.dane.domenyLacznie;
  if (!lacznie) return;
  const pary = Object.entries(lacznie);
  if (pary.length <= MAKS_DOMEN_LACZNIE) return;
  pary.sort((a, b) => b[1] - a[1]);
  magazyn.dane.domenyLacznie = Object.fromEntries(pary.slice(0, MAKS_DOMEN_LACZNIE));
}

/** Odlozony zapis bilansu - licznik nie moze pisac po dysku przy kazdym zadaniu. */
let timerZapisu = null;
function _zaplanujZapis() {
  if (timerZapisu) return;
  timerZapisu = setTimeout(() => {
    timerZapisu = null;
    _przytnijLacznie();
    magazyn.utrwal();
  }, 30000);
  if (typeof timerZapisu.unref === 'function') timerZapisu.unref();
}

/** Natychmiastowy zapis bilansu (zamkniecie programu, zmiana konta). */
function utrwalTeraz() {
  if (timerZapisu) { clearTimeout(timerZapisu); timerZapisu = null; }
  _przytnijLacznie();
  magazyn.utrwal();
}

/** Podsumowanie dla witryny: liczba zablokowanych zadan i domeny. */
function podsumowanie(url) {
  const host = _hostZUrl(url);
  const wpis = licznik.get(host) || { razem: 0, domeny: {} };
  return {
    host,
    aktywna: czyAktywna(host),
    globalna: magazyn.dane.wlaczona,
    razem: wpis.razem,
    domeny: Object.entries(wpis.domeny)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([domena, ile]) => ({ domena, ile })),
  };
}

/** Wlacza/wylacza tarcze dla konkretnej witryny. */
function przelaczWitryne(url) {
  const host = _hostZUrl(url);
  if (!host) return false;
  const i = magazyn.dane.witrynyWylaczone.indexOf(host);
  if (i >= 0) magazyn.dane.witrynyWylaczone.splice(i, 1);
  else magazyn.dane.witrynyWylaczone.push(host);
  magazyn.utrwal();
  return czyAktywna(host);
}

function przelaczGlobalnie() {
  magazyn.dane.wlaczona = !magazyn.dane.wlaczona;
  magazyn.utrwal();
  return magazyn.dane.wlaczona;
}

function dodajDomene(domena) {
  const d = String(domena || '').trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return false;
  if (magazyn.dane.domenyWlasne.includes(d)) return false;
  magazyn.dane.domenyWlasne.push(d);
  magazyn.utrwal();
  _przelicz();
  return true;
}

function usunDomene(domena) {
  const przed = magazyn.dane.domenyWlasne.length;
  magazyn.dane.domenyWlasne = magazyn.dane.domenyWlasne.filter((d) => d !== domena);
  if (magazyn.dane.domenyWlasne.length === przed) return false;
  magazyn.utrwal();
  _przelicz();
  return true;
}

/**
 * Domeny z tekstu listy. Rozpoznaje format hosts (`0.0.0.0 domena`), goly spis
 * po jednej domenie w wierszu i reguly Adblocka postaci `||domena^`. Komentarze
 * (`#`, `!`) i wpisy, ktore nie wygladaja na nazwe domeny, sa pomijane.
 */
function _domenyZTekstu(tekst) {
  const wynik = new Set();
  for (const surowy of String(tekst || '').split(/\r?\n/)) {
    let linia = surowy.trim();
    if (!linia || linia.startsWith('#') || linia.startsWith('!')) continue;
    const regula = linia.match(/^\|\|([^\^/$]+)\^?/);
    if (regula) linia = regula[1];
    else {
      const czesci = linia.split(/\s+/);
      linia = czesci.length > 1 ? czesci[1] : czesci[0];
    }
    linia = linia.toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(linia)) continue;
    if (linia === 'localhost' || linia === 'local') continue;
    wynik.add(linia);
    if (wynik.size >= LIMIT_SUBSKRYPCJI) break;
  }
  return [...wynik];
}

function _pobierzTekst(url) {
  return new Promise((rozwiaz, odrzuc) => {
    let gotowe = false;
    const budzik = setTimeout(() => {
      if (!gotowe) { gotowe = true; odrzuc(new Error('przekroczony czas')); }
    }, LIMIT_POBIERANIA_MS);
    try {
      const zadanie = net.request({ method: 'GET', url });
      zadanie.on('response', (odp) => {
        const czesci = [];
        odp.on('data', (c) => czesci.push(c));
        odp.on('end', () => {
          clearTimeout(budzik);
          if (gotowe) return;
          gotowe = true;
          if (odp.statusCode >= 400) { odrzuc(new Error('HTTP ' + odp.statusCode)); return; }
          rozwiaz(Buffer.concat(czesci).toString('utf8'));
        });
      });
      zadanie.on('error', (b) => {
        clearTimeout(budzik);
        if (!gotowe) { gotowe = true; odrzuc(b); }
      });
      zadanie.end();
    } catch (b) {
      clearTimeout(budzik);
      if (!gotowe) { gotowe = true; odrzuc(b); }
    }
  });
}

/**
 * Pobiera liste domen z adresu Operatora i podmienia nia poprzednie pobranie.
 * Lista wbudowana i domeny wlasne zostaja - subskrypcja tylko je uzupelnia.
 */
async function aktualizujZeZrodla(url, terazMs) {
  const adres = String(url || magazyn.dane.zrodloListy || '').trim();
  if (!adres) return { ok: false, blad: 'Nie podano adresu listy.' };
  if (!/^https?:\/\//i.test(adres)) return { ok: false, blad: 'Adres listy musi być http(s).' };
  let tekst;
  try { tekst = await _pobierzTekst(adres); }
  catch (blad) { return { ok: false, blad: 'Nie udało się pobrać listy: ' + blad.message }; }
  const domeny = _domenyZTekstu(tekst);
  if (!domeny.length) return { ok: false, blad: 'Źródło nie zawiera domen w znanym formacie.' };
  magazyn.dane.zrodloListy = adres;
  magazyn.dane.domenyZrodla = domeny;
  magazyn.dane.zrodloCzas = Number(terazMs) || Date.now();
  magazyn.utrwal();
  _przelicz();
  dz.informacja('lista domen zaktualizowana:', domeny.length, 'domen z', adres);
  return { ok: true, domen: domeny.length, zrodlo: adres, czas: magazyn.dane.zrodloCzas };
}

/** Usuwa subskrypcje: zostaje lista wbudowana i domeny wlasne. */
function usunZrodlo() {
  magazyn.dane.zrodloListy = '';
  magazyn.dane.domenyZrodla = [];
  magazyn.dane.zrodloCzas = 0;
  magazyn.utrwal();
  _przelicz();
  return { ok: true };
}

function stan() {
  const lacznie = magazyn.dane.domenyLacznie || {};
  return {
    wlaczona: magazyn.dane.wlaczona,
    liczbaDomen: zbiorDomen.size,
    domenyWlasne: magazyn.dane.domenyWlasne.slice(),
    witrynyWylaczone: magazyn.dane.witrynyWylaczone.slice(),
    // Bilans od instalacji: przezywa restart programu.
    zablokowaneRazem: magazyn.dane.zablokowaneRazem || 0,
    zablokowaneOd: magazyn.dane.zablokowaneOd || 0,
    zrodloListy: magazyn.dane.zrodloListy || '',
    domenZeZrodla: (magazyn.dane.domenyZrodla || []).length,
    zrodloCzas: magazyn.dane.zrodloCzas || 0,
    najczestsze: Object.entries(lacznie)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([domena, ile]) => ({ domena, ile })),
  };
}

module.exports = {
  inicjuj, podepnijSesje, podsumowanie, przelaczWitryne, przelaczGlobalnie,
  dodajDomene, usunDomene, stan, czyAktywna, utrwalTeraz,
  aktualizujZeZrodla, usunZrodlo,
  // Wystawione do testu: rozbior listy domen nie wymaga sieci.
  domenyZTekstu: _domenyZTekstu,
};
