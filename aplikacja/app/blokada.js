// Danaco Lynx - tarcza prywatnosci: blokowanie zadan do znanych domen
// sledzacych i reklamowych na poziomie sesji.
// Dopasowanie po nazwie domeny, nie pelny silnik regul - uzasadnienie
// w dokumentacja/ARCHITEKTURA.md, sekcja 4.

'use strict';

const { Magazyn } = require('./magazyn');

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
});

/** Licznik zablokowanych zadan per host strony (pamiec procesu, nie plik). */
const licznik = new Map();
let zbiorDomen = new Set();

function inicjuj(katalogUserData) {
  magazyn.inicjuj(katalogUserData);
  _przelicz();
}

function _przelicz() {
  zbiorDomen = new Set([...DOMENY_WBUDOWANE, ...magazyn.dane.domenyWlasne]);
}

/** Host zadania pasuje do listy, gdy jest rowny domenie albo jej poddomena. */
function _pasuje(host) {
  const h = String(host || '').toLowerCase();
  if (zbiorDomen.has(h)) return true;
  for (const domena of zbiorDomen) {
    if (h.endsWith('.' + domena)) return true;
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

/** Odlozony zapis bilansu - licznik nie moze pisac po dysku przy kazdym zadaniu. */
let timerZapisu = null;
function _zaplanujZapis() {
  if (timerZapisu) return;
  timerZapisu = setTimeout(() => {
    timerZapisu = null;
    magazyn.utrwal();
  }, 30000);
  if (typeof timerZapisu.unref === 'function') timerZapisu.unref();
}

/** Natychmiastowy zapis bilansu (zamkniecie programu, zmiana konta). */
function utrwalTeraz() {
  if (timerZapisu) { clearTimeout(timerZapisu); timerZapisu = null; }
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
    najczestsze: Object.entries(lacznie)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([domena, ile]) => ({ domena, ile })),
  };
}

module.exports = {
  inicjuj, podepnijSesje, podsumowanie, przelaczWitryne, przelaczGlobalnie,
  dodajDomene, usunDomene, stan, czyAktywna, utrwalTeraz,
};
