// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - zrzuty ekranu i wydruk do PDF; pliki w userData/zrzuty.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { shell } = require('electron');

const { Magazyn, nowyId } = require('./magazyn');
const { dziennik } = require('./dziennik');
const dz = dziennik('zrzuty');

const magazyn = new Magazyn('zrzuty.json', { zrzuty: [] });
let katalogZrzutow = null;

function inicjuj(katalogUserData) {
  magazyn.inicjuj(katalogUserData);
  katalogZrzutow = path.join(katalogUserData, 'zrzuty');
  try { fs.mkdirSync(katalogZrzutow, { recursive: true }); }
  catch (blad) { dz.ostrzezenie('nie mozna utworzyc katalogu:', blad.message); }
}

/** Nazwa pliku z daty i hosta - bez znakow spoza zbioru bezpiecznego. */
function _nazwaPliku(url, rozszerzenie) {
  let host = 'strona';
  try { host = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '') || 'strona'; } catch { /* domyslna */ }
  const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return host + '-' + stempel + '.' + rozszerzenie;
}

/** Powyzej tej wysokosci dokumentu rezygnujemy - zrzut bylby nie do otwarcia. */
const LIMIT_WYSOKOSCI_PX = 20000;

/**
 * Zrzut CALEJ strony przez protokol debugowania (`captureBeyondViewport`);
 * `capturePage` widzi tylko okno. Null, gdy debugger jest juz zajety.
 */
async function _pelnaStrona(wc) {
  let podpiety = false;
  try {
    wc.debugger.attach('1.3');
    podpiety = true;
    const metryka = await wc.debugger.sendCommand('Page.getLayoutMetrics');
    const rozmiar = metryka.cssContentSize || metryka.contentSize;
    if (!rozmiar || !rozmiar.width || !rozmiar.height) return null;
    if (rozmiar.height > LIMIT_WYSOKOSCI_PX) {
      dz.ostrzezenie('dokument ma', Math.round(rozmiar.height),
        'px wysokosci - zrzut ograniczony do', LIMIT_WYSOKOSCI_PX, 'px');
    }
    const wynik = await wc.debugger.sendCommand('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: {
        x: 0,
        y: 0,
        width: Math.ceil(rozmiar.width),
        height: Math.min(Math.ceil(rozmiar.height), LIMIT_WYSOKOSCI_PX),
        scale: 1,
      },
    });
    return wynik && wynik.data ? Buffer.from(wynik.data, 'base64') : null;
  } catch (blad) {
    dz.ostrzezenie('pelny zrzut nieudany:', blad.message);
    return null;
  } finally {
    if (podpiety) {
      try { wc.debugger.detach(); } catch { /* juz odpiety */ }
    }
  }
}

/** Zrzut strony z podanego webContents. */
async function zrzut(wc, opcje) {
  if (!wc || wc.isDestroyed() || !katalogZrzutow) {
    return { ok: false, blad: 'Brak aktywnej strony.' };
  }
  const o = opcje || {};
  try {
    let bajty;
    if (o.pelna) {
      bajty = await _pelnaStrona(wc);
      if (!bajty) {
        // Zapasowo sam widoczny obszar - uzytkownik ma o tym wiedziec.
        dz.ostrzezenie('zrzut calej strony niedostepny - zapisano widoczny obszar');
        bajty = (await wc.capturePage()).toPNG();
      }
    } else {
      bajty = (await wc.capturePage(o.obszar)).toPNG();
    }
    const nazwa = _nazwaPliku(wc.getURL(), 'png');
    const sciezka = path.join(katalogZrzutow, nazwa);
    fs.writeFileSync(sciezka, bajty, { mode: 0o600 });

    const wpis = {
      id: nowyId(),
      nazwa,
      sciezka,
      url: wc.getURL(),
      tytul: wc.getTitle(),
      rodzaj: 'png',
      utworzony: new Date().toISOString(),
    };
    magazyn.dane.zrzuty.push(wpis);
    magazyn.utrwal();
    return { ok: true, wpis };
  } catch (blad) {
    return { ok: false, blad: blad.message };
  }
}

/** Wydruk biezacej strony do pliku PDF w katalogu zrzutow. */
async function doPdf(wc) {
  if (!wc || wc.isDestroyed() || !katalogZrzutow) {
    return { ok: false, blad: 'Brak aktywnej strony.' };
  }
  try {
    const bufor = await wc.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'default' },
    });
    const nazwa = _nazwaPliku(wc.getURL(), 'pdf');
    const sciezka = path.join(katalogZrzutow, nazwa);
    fs.writeFileSync(sciezka, bufor, { mode: 0o600 });

    const wpis = {
      id: nowyId(),
      nazwa,
      sciezka,
      url: wc.getURL(),
      tytul: wc.getTitle(),
      rodzaj: 'pdf',
      utworzony: new Date().toISOString(),
    };
    magazyn.dane.zrzuty.push(wpis);
    magazyn.utrwal();
    return { ok: true, wpis };
  } catch (blad) {
    return { ok: false, blad: blad.message };
  }
}

function lista() { return magazyn.dane.zrzuty.slice().reverse(); }

function otworzFolder(id) {
  const w = magazyn.dane.zrzuty.find((x) => x.id === id);
  if (!w) return false;
  shell.showItemInFolder(w.sciezka);
  return true;
}

/** Otwiera zrzut w domyslnej przegladarce obrazow systemu. */
async function otworzPlik(id) {
  const w = magazyn.dane.zrzuty.find((x) => x.id === id);
  if (!w || !fs.existsSync(w.sciezka)) return false;
  const blad = await shell.openPath(w.sciezka);
  return !blad;
}

/** Usuwa wpis oraz plik z dysku. */
function usun(id) {
  const w = magazyn.dane.zrzuty.find((x) => x.id === id);
  if (!w) return false;
  try { fs.unlinkSync(w.sciezka); } catch { /* plik mogl zostac usuniety recznie */ }
  magazyn.dane.zrzuty = magazyn.dane.zrzuty.filter((x) => x.id !== id);
  magazyn.utrwal();
  return true;
}

module.exports = { inicjuj, zrzut, doPdf, lista, otworzFolder, otworzPlik, usun };
