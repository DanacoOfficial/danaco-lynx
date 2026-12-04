// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - witryny zainstalowane jako aplikacje.
// Kazda pozycja to adres otwierany w osobnym oknie bez paska kart: strona
// firmowa zachowuje sie jak program, a nie jak karta wsrod dwudziestu innych.
'use strict';

const { BrowserWindow, shell } = require('electron');
const { Magazyn } = require('./magazyn');
const { dziennik } = require('./dziennik');

const dz = dziennik('aplikacje');
const magazyn = new Magazyn('aplikacje.json', { pozycje: [] });

/** @type {Map<string, import('electron').BrowserWindow>} otwarte okna wg id */
const otwarte = new Map();

function inicjuj(katalogUserData) {
  magazyn.inicjuj(katalogUserData);
}

function _identyfikator(url) {
  // Port wchodzi do identyfikatora jako '-1234': dwie aplikacje na tym samym
  // hoscie i roznych portach to dwie rozne aplikacje.
  try { return new URL(url).host.toLowerCase().replace(/:/g, '-').replace(/[^a-z0-9.-]/g, ''); }
  catch { return String(Date.now()); }
}

/** Lista zainstalowanych aplikacji (kopia). */
function lista() {
  return magazyn.dane.pozycje.map((p) => ({ ...p, otwarta: otwarte.has(p.id) }));
}

/**
 * Zapisuje biezaca witryne jako aplikacje.
 * @param {{url:string, nazwa?:string, ikona?:string}} wpis
 */
function zainstaluj(wpis) {
  const url = String(wpis && wpis.url ? wpis.url : '').trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, blad: 'Aplikacją może zostać tylko strona http(s).' };
  const id = _identyfikator(url);
  const nazwa = String(wpis.nazwa || '').trim() || _identyfikator(url);
  const istnieje = magazyn.dane.pozycje.find((p) => p.id === id);
  if (istnieje) {
    istnieje.url = url;
    istnieje.nazwa = nazwa;
    istnieje.ikona = wpis.ikona || istnieje.ikona || null;
  } else {
    magazyn.dane.pozycje.push({ id, nazwa, url, ikona: wpis.ikona || null, dodano: Date.now() });
  }
  magazyn.utrwal();
  return { ok: true, id, nazwa };
}

function usun(id) {
  const przed = magazyn.dane.pozycje.length;
  magazyn.dane.pozycje = magazyn.dane.pozycje.filter((p) => p.id !== id);
  if (magazyn.dane.pozycje.length === przed) return false;
  magazyn.utrwal();
  const okno = otwarte.get(id);
  if (okno && !okno.isDestroyed()) okno.close();
  return true;
}

/**
 * Otwiera aplikacje w osobnym oknie. Okno ma wlasny pasek tytulu systemu i
 * skroty nawigacji, ale zadnego paska kart - to ma byc program, nie karta.
 * @param {string} id
 * @param {{preload:string, podepnijMenuStrony?:Function}} opcje
 */
function uruchom(id, opcje) {
  const wpis = magazyn.dane.pozycje.find((p) => p.id === id);
  if (!wpis) return { ok: false, blad: 'Nie ma takiej aplikacji.' };

  const juz = otwarte.get(id);
  if (juz && !juz.isDestroyed()) { juz.focus(); return { ok: true, id, ponownie: true }; }

  // Okno wraca tam, gdzie je zostawiono - zapisujemy rozmiar i polozenie przy
  // zamknieciu, bo aplikacja witryny bywa otwierana codziennie w tym samym
  // miejscu pulpitu.
  const zapisane = wpis.okno && Number.isFinite(wpis.okno.szerokosc) ? wpis.okno : null;
  const okno = new BrowserWindow({
    width: zapisane ? Math.max(480, Math.round(zapisane.szerokosc)) : 1100,
    height: zapisane ? Math.max(360, Math.round(zapisane.wysokosc)) : 780,
    x: zapisane && Number.isFinite(zapisane.x) ? Math.round(zapisane.x) : undefined,
    y: zapisane && Number.isFinite(zapisane.y) ? Math.round(zapisane.y) : undefined,
    title: wpis.nazwa,
    autoHideMenuBar: true,
    webPreferences: {
      preload: opcje && opcje.preload ? opcje.preload : undefined,
      contextIsolation: true, // BEZPIECZENSTWO
      nodeIntegration: false, // BEZPIECZENSTWO
      sandbox: true,
    },
  });
  otwarte.set(id, okno);
  okno.on('close', () => {
    try {
      const g = okno.getBounds();
      wpis.okno = { szerokosc: g.width, wysokosc: g.height, x: g.x, y: g.y };
      magazyn.utrwal();
    } catch { /* okno moglo juz zniknac */ }
  });
  okno.on('closed', () => otwarte.delete(id));

  const wc = okno.webContents;
  if (opcje && typeof opcje.podepnijMenuStrony === 'function') opcje.podepnijMenuStrony(wc);

  // Skroty okna aplikacji: nawigacja i odswiezanie bez paska przegladarki.
  wc.on('before-input-event', (zdarzenie, wejscie) => {
    if (wejscie.type !== 'keyDown') return;
    const nawigacja = wc.navigationHistory;
    if (wejscie.alt && wejscie.key === 'ArrowLeft' && nawigacja.canGoBack()) {
      zdarzenie.preventDefault(); nawigacja.goBack();
    } else if (wejscie.alt && wejscie.key === 'ArrowRight' && nawigacja.canGoForward()) {
      zdarzenie.preventDefault(); nawigacja.goForward();
    } else if (wejscie.control && wejscie.key.toLowerCase() === 'r') {
      zdarzenie.preventDefault(); wc.reload();
    } else if (wejscie.key === 'F12') {
      zdarzenie.preventDefault();
      if (wc.isDevToolsOpened()) wc.closeDevTools(); else wc.openDevTools({ mode: 'right' });
    }
  });

  // Odsylacz poza domene aplikacji idzie do przegladarki systemowej, zeby
  // okno aplikacji nie zamienilo sie w druga przegladarke bez paska adresu.
  const domenaApp = _identyfikator(wpis.url);
  wc.setWindowOpenHandler(({ url }) => {
    if (_identyfikator(url) === domenaApp) return { action: 'allow' };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.loadURL(wpis.url);
  dz.informacja('uruchomiono aplikacje', wpis.nazwa);
  return { ok: true, id };
}

module.exports = { inicjuj, lista, zainstaluj, usun, uruchom };
