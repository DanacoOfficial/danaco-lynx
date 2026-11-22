// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - menedzer pobieran: przechwytuje 'will-download', sledzi
// postep, utrwala pozycje zamkniete i przerwane.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, shell } = require('electron');
const ustawienia = require('./ustawienia');
const { dziennik } = require('./dziennik');
const dz = dziennik('pobierania');

let sciezkaPliku = null;
/** Sesja, w ktorej pracuja pobrania - potrzebna do wznawiania przerwanych. */
let sesja = null;
let rozglosZmiane = () => {}; // wstrzykiwane z main.js (broadcast do stron lynx://)

/** @type {Map<number, {item: import('electron').DownloadItem, stan: object}>} */
const aktywne = new Map();
/** @type {Array<object>} historia ukonczonych/anulowanych/bledow */
let historia = [];
let licznikId = 0;
/** Id anulowane przez uzytkownika - reszta 'cancelled' to zamkniecie programu. */
const anulowaneRecznie = new Set();
// Sesje juz obsluzone. Bez tego kazde przelaczenie konta dokladalo kolejnego
// sluchacza 'will-download' do tej samej sesji i jedno pobranie liczylo sie
// wielokrotnie (audyt 17.09.2026).
const sesjePodpiete = new WeakSet();

function inicjuj(katalogUserData, funkcjaRozglos) {
  sciezkaPliku = path.join(katalogUserData, 'pobierania.json');
  if (typeof funkcjaRozglos === 'function') rozglosZmiane = funkcjaRozglos;
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      if (Array.isArray(dane)) historia = dane;
      // Przerwane bez danych do wznowienia to juz tylko blad.
      for (const p of historia) {
        if (p.stan === 'przerwane' && !p.wznowienie) p.stan = 'blad';
      }
    }
  } catch (blad) {
    dz.ostrzezenie('Blad wczytywania:', blad.message);
    historia = [];
  }
  licznikId = historia.reduce((maks, p) => Math.max(maks, Number(p.id) || 0), 0);
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    // Chromium nie zawsze domyka przerwane pobranie zdarzeniem `done`.
    const zawieszone = [...aktywne.values()]
      .map((r) => r.stan)
      .filter((st) => st.stan === 'przerwane' && !st.prywatne);
    const doZapisu = [...historia, ...zawieszone].slice(-500);
    // Zapis atomowy: przerwany zapis nie ma prawa zostawic obcietego pliku.
    const tmp = sciezkaPliku + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(doZapisu, null, 0), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, sciezkaPliku);
  } catch (blad) {
    dz.ostrzezenie('Blad zapisu:', blad.message);
  }
}

/** Pelna lista: aktywne (najpierw) + historia (najnowsze pierwsze). */
function lista() {
  const trwajace = [...aktywne.values()].map((r) => r.stan);
  return [...trwajace, ...[...historia].reverse()];
}

function _powiadom() { rozglosZmiane(lista()); }

/**
 * Katalog pobran. Pierwszenstwo ma katalog wskazany przez Operatora
 * w ustawieniach; gdy go nie ma albo zniknal z dysku, wracamy do katalogu
 * systemowego, a gdy i tego system nie zna - do `Pobrane`/`Downloads`.
 */
function _katalogPobran() {
  const wlasny = String(ustawienia.pobierz('katalogPobran') || '').trim();
  if (wlasny) {
    try { if (fs.statSync(wlasny).isDirectory()) return wlasny; } catch { /* wracamy nizej */ }
  }
  const dom = app.getPath('home');
  const wskazany = app.getPath('downloads');
  if (path.resolve(wskazany) !== path.resolve(dom)) return wskazany;
  for (const nazwa of ['Pobrane', 'Downloads']) {
    const kandydat = path.join(dom, nazwa);
    try { if (fs.statSync(kandydat).isDirectory()) return kandydat; } catch { /* nastepny */ }
  }
  return path.join(dom, 'Downloads');
}

/** Zwraca sciezke, ktora nie jest zajeta: `plik.txt`, `plik (2).txt`, ... */
function _wolnaSciezka(katalog, nazwa) {
  fs.mkdirSync(katalog, { recursive: true });
  const rozszerzenie = path.extname(nazwa);
  const rdzen = path.basename(nazwa, rozszerzenie);
  let kandydat = path.join(katalog, nazwa);
  let numer = 1;
  while (fs.existsSync(kandydat)) {
    numer += 1;
    kandydat = path.join(katalog, rdzen + ' (' + numer + ')' + rozszerzenie);
  }
  return kandydat;
}

/**
 * Podpina obsluge pobierania do sesji Electrona.
 * @param {import('electron').Session} ses sesja
 * @param {{prywatna?: boolean}} [opcje] sesja karty prywatnej: pobranie jest
 *   widoczne w menedzerze, dopoki trwa, ale nie trafia do pliku historii.
 */
function podepnijSesje(ses, opcje = {}) {
  // Wznawianie chodzi po sesji zwyklej: sesja prywatna ginie razem z karta,
  // a jej pobrania i tak nie trafiaja do historii. Bez tego warunku podpiecie
  // sesji prywatnej przestawialo wznawianie na sesje, ktorej za chwile nie ma.
  if (!opcje.prywatna || !sesja) sesja = ses;
  if (sesjePodpiete.has(ses)) return;
  sesjePodpiete.add(ses);
  const prywatna = Boolean(opcje.prywatna);
  ses.on('will-download', (_zdarzenie, item) => {
    const id = ++licznikId;
    // Zapis bez okna dialogowego, kolizje nazw rozwiazuje przyrostek liczbowy.
    // Operator moze jednak chciec decydowac za kazdym razem - wtedy nie
    // ustawiamy sciezki i Electron sam pokazuje okno zapisu systemu.
    if (!ustawienia.pobierz('pytajGdzieZapisac')) {
      try {
        const cel = _wolnaSciezka(_katalogPobran(), item.getFilename());
        item.setSavePath(cel);
      } catch (blad) {
        dz.ostrzezenie('nie moge ustalic sciezki zapisu:', blad.message);
      }
    }
    const stan = {
      id,
      nazwa: item.getFilename(),
      url: item.getURL(),
      sciezka: '',
      calkowite: item.getTotalBytes(),
      odebrane: 0,
      stan: 'w-toku',        // w-toku | wstrzymane | ukonczone | anulowane | blad
      czasStart: new Date().toISOString(),
      prywatne: prywatna,
    };
    aktywne.set(id, { item, stan });
    _powiadom();

    item.on('updated', (_zd, powod) => {
      stan.odebrane = item.getReceivedBytes();
      stan.calkowite = item.getTotalBytes();
      stan.sciezka = item.getSavePath();
      const przerwane = powod === 'interrupted';
      stan.stan = item.isPaused() ? 'wstrzymane' : (przerwane ? 'przerwane' : 'w-toku');
      _zapamietajWznowienie(stan, item);
      // Zapis od razu: `done` moze juz nie przyjsc.
      if (przerwane && !prywatna) _utrwal();
      _powiadom();
    });

    item.once('done', (_zd, stanKoncowy) => {
      stan.odebrane = item.getReceivedBytes();
      stan.sciezka = item.getSavePath();
      stan.czasKoniec = new Date().toISOString();
      if (stanKoncowy === 'completed') {
        stan.stan = 'ukonczone';
        delete stan.wznowienie;
      } else if (stanKoncowy === 'cancelled' && anulowaneRecznie.has(id)) {
        stan.stan = 'anulowane';
        delete stan.wznowienie;
      } else {
        // Dane do wznowienia zostaja - reszte da sie dociagnac po restarcie.
        stan.stan = 'przerwane';
        _zapamietajWznowienie(stan, item);
      }
      aktywne.delete(id);
      anulowaneRecznie.delete(id);
      // Pobranie z karty prywatnej nie zostawia sladu w historii ani w pliku -
      // to ta sama zasada, co brak wpisu w historii przegladania.
      if (!prywatna && !historia.some((p) => p.id === id)) historia.push({ ...stan });
      if (!prywatna) _utrwal();
      _powiadom();
    });
  });
}

function pauza(id) {
  const r = aktywne.get(Number(id));
  if (r && !r.item.isPaused()) { r.item.pause(); return true; }
  return false;
}

function wznow(id) {
  const r = aktywne.get(Number(id));
  if (r && r.item.isPaused()) { r.item.resume(); return true; }
  return _wznowPrzerwane(Number(id));
}

/** Zbiera dane, ktorych oczekuje `session.createInterruptedDownload`. */
function _zapamietajWznowienie(stan, item) {
  const sciezka = item.getSavePath();
  if (!sciezka || typeof item.getURLChain !== 'function') return;
  // Przy przerwaniu Chromium zeruje licznik - nie nadpisuj sensownego zapisu.
  if (item.getReceivedBytes() === 0 && stan.wznowienie) return;
  stan.wznowienie = {
    urlChain: item.getURLChain(),
    sciezka,
    offset: item.getReceivedBytes(),
    dlugosc: item.getTotalBytes(),
    typ: item.getMimeType(),
    zmodyfikowano: item.getLastModifiedTime(),
    etag: item.getETag(),
    poczatek: Math.floor(new Date(stan.czasStart).getTime() / 1000),
  };
}

/** Podejmuje pobranie przerwane wczesniej (takze przed restartem programu). */
function _wznowPrzerwane(id) {
  const wpis = historia.find((p) => p.id === id)
    || (aktywne.get(id) || {}).stan;
  if (!wpis || wpis.stan !== 'przerwane' || !wpis.wznowienie || !sesja) return false;
  const w = wpis.wznowienie;
  // Chromium sprzata plik czesciowy, gdy przerwanie uzna za niewznawialne.
  // Zostaje wtedy pobranie od nowa pod ten sam adres docelowy.
  if (!w.offset || !fs.existsSync(w.sciezka)) {
    try {
      sesja.downloadURL(wpis.url);
    } catch (blad) {
      dz.ostrzezenie('ponowne pobranie nieudane:', blad.message);
      return false;
    }
    historia = historia.filter((p) => p.id !== id);
    aktywne.delete(id);
    _utrwal();
    _powiadom();
    return true;
  }
  try {
    sesja.createInterruptedDownload({
      path: w.sciezka,
      urlChain: w.urlChain,
      mimeType: w.typ,
      offset: w.offset,
      length: w.dlugosc,
      lastModified: w.zmodyfikowano,
      eTag: w.etag,
      startTime: w.poczatek,
    });
    // Wpis wroci jako nowe pobranie przez zdarzenie will-download.
    historia = historia.filter((p) => p.id !== id);
    aktywne.delete(id);
    _utrwal();
    _powiadom();
    return true;
  } catch (blad) {
    dz.ostrzezenie('wznowienie nieudane:', blad.message);
    return false;
  }
}

function anuluj(id) {
  const r = aktywne.get(Number(id));
  if (r) { anulowaneRecznie.add(Number(id)); r.item.cancel(); return true; }
  return false;
}

/** Otwiera plik w menedzerze plikow (podswietla go). */
function otworzFolder(id) {
  id = Number(id);
  const r = aktywne.get(id);
  const sciezka = r ? r.stan.sciezka : (historia.find((p) => p.id === id) || {}).sciezka;
  if (sciezka && fs.existsSync(sciezka)) { shell.showItemInFolder(sciezka); return true; }
  return false;
}

/** Otwiera pobrany plik w domyslnej aplikacji systemu. */
async function otworzPlik(id) {
  id = Number(id);
  const r = aktywne.get(id);
  const sciezka = r ? r.stan.sciezka : (historia.find((p) => p.id === id) || {}).sciezka;
  if (!sciezka || !fs.existsSync(sciezka)) return false;
  // openPath zwraca pusty napis przy powodzeniu, komunikat bledu przy porazce.
  const blad = await shell.openPath(sciezka);
  return !blad;
}

/** Usuwa pozycje z historii pobieran (nie dotyczy plikow na dysku). */
function usun(id) {
  id = Number(id);
  const przed = historia.length;
  historia = historia.filter((p) => p.id !== id);
  if (historia.length !== przed) { _utrwal(); _powiadom(); return true; }
  return false;
}

/** Czysci liste ukonczonych pobieran (aktywne pozostaja). */
function wyczysc() {
  historia = [];
  _utrwal();
  _powiadom();
  return true;
}

module.exports = { inicjuj, podepnijSesje, lista, pauza, wznow, anuluj,
  otworzFolder, otworzPlik, usun, wyczysc };
