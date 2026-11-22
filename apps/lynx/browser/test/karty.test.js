// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test menedzera kart BEZ GUI (atrapa WebContentsView i sesji Electrona).
// Uruchomienie:  node app/test/karty.test.js
// Sprawdza: uklad obszaru (podzial, proporcje, panel narzedzi), kolejnosc
// i przypinanie, kosz zamknietych kart, bufor konsoli, blokade wiersza
// polecen na stronach lynx:// oraz odtwarzanie sesji z przelaczeniem kontekstu.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// --- Atrapy: WebContentsView, nawigacja, sesja
function atrapaTresci(url) {
  const nasluchy = new Map();
  return {
    id: Math.floor(Math.random() * 1e6),
    _url: url || 'lynx://start',
    _zniszczona: false,
    _narzedzia: false,
    navigationHistory: { canGoBack: () => false, canGoForward: () => false },
    on(kanal, funkcja) { nasluchy.set(kanal, funkcja); },
    once(kanal, funkcja) { nasluchy.set(kanal, funkcja); },
    // Electron podaje nasluchom najpierw obiekt zdarzenia; nowy ksztalt
    // console-message przychodzi jako sam obiekt - stad dwie drogi.
    emit(kanal, ...reszta) {
      const f = nasluchy.get(kanal);
      if (f) f({}, ...reszta);
    },
    emitSurowe(kanal, ...reszta) {
      const f = nasluchy.get(kanal);
      if (f) f(...reszta);
    },
    send() {},
    loadURL(u) { this._url = u; },
    getURL() { return this._url; },
    getTitle() { return 'Atrapa'; },
    setZoomFactor() {},
    setAudioMuted() {},
    isDestroyed() { return this._zniszczona; },
    close() { this._zniszczona = true; },
    executeJavaScript: async (kod) => 'WYNIK:' + String(kod).length,
    isDevToolsOpened() { return this._narzedzia; },
    openDevTools() { this._narzedzia = true; },
    closeDevTools() { this._narzedzia = false; },
    setDevToolsWebContents() {},
    reload() {}, reloadIgnoringCache() {}, stop() {},
    findInPage() {}, stopFindInPage() {},
    session: {},
  };
}

class AtrapaWidoku {
  constructor() {
    this.webContents = atrapaTresci();
    this.granice = null;
    this.widoczny = true;
  }
  setBounds(g) { this.granice = g; }
  setVisible(w) { this.widoczny = w; }
}

const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = {
  WebContentsView: AtrapaWidoku,
  app: { getPath: () => os.tmpdir() },
  session: { defaultSession: {}, fromPartition: () => ({}) },
  net: { request: () => ({ on() {}, end() {} }) },
  safeStorage: { isEncryptionAvailable: () => false, getSelectedStorageBackend: () => 'basic_text' },
  shell: { openPath: async () => '', openExternal: async () => {} },
  clipboard: { writeText() {}, readText: () => '' },
  Menu: class { append() {} popup() {} },
  MenuItem: class {},
  dialog: {},
  ipcMain: { handle() {}, on() {} },
  nativeTheme: {},
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  webContents: { getAllWebContents: () => [] },
};
require.cache[idElectron].loaded = true;

const { MenedzerKart } = require('../karty');
const ustawienia = require('../ustawienia');
const historia = require('../historia');

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-karty-'));
// Katalog proby znika po biegu - inaczej po kazdym `npm test` zostaje
// w /tmp kolejny smiec (po dobie pracy bylo ich blisko trzysta).
process.on('exit', () => fs.rmSync(katalog, { recursive: true, force: true }));

ustawienia.inicjuj(katalog);
historia.inicjuj(katalog);
MenedzerKart.inicjujPowiekszenia(katalog);

let zaliczone = 0;
function ok(opis) { console.log('  OK ' + opis); zaliczone++; }

function nowyMenedzer() {
  const dzieci = [];
  const okno = {
    contentView: {
      addChildView: (w) => dzieci.push(w),
      removeChildView: (w) => {
        const i = dzieci.indexOf(w);
        if (i >= 0) dzieci.splice(i, 1);
      },
    },
    getContentSize: () => [1200, 800],
  };
  const widokUI = { webContents: { isDestroyed: () => false, send() {} } };
  const m = new MenedzerKart(okno, widokUI, { preloadKarty: 'atrapa.js' });
  m.ustawObszar({ x: 0, y: 100, width: 1200, height: 700 });
  return m;
}

// --- 1. Kolejnosc i przypinanie
{
  const m = nowyMenedzer();
  const a = m.nowaKarta('https://a.example/');
  const b = m.nowaKarta('https://b.example/');
  const c = m.nowaKarta('https://c.example/');
  assert.deepEqual(m.kolejnosc, [a, b, c]);
  m.przypnij(c);
  assert.equal(m.kolejnosc[0], c, 'przypieta karta idzie na poczatek paska');
  m.przypnij(c);
  assert.equal(m.kolejnosc[m.kolejnosc.length - 1], c, 'odpieta wraca na koniec');
  ok('kolejnosc paska i przypinanie');
}

// --- 2. Kosz zamknietych kart
{
  const m = nowyMenedzer();
  m.nowaKarta('https://zostaje.example/');
  const doZamkniecia = m.nowaKarta('https://kosz.example/');
  m.zamknijKarte(doZamkniecia);
  assert.equal(m.kosz[0].url, 'https://kosz.example/');
  const wrocil = m.przywrocZamknieta();
  assert.ok(wrocil, 'przywrocenie zwraca id nowej karty');
  assert.equal(m.karty.get(wrocil).url, 'https://kosz.example/');
  ok('kosz pamieta zamkniete karty i je przywraca');
}

// --- 3. Karta przypieta nie daje sie zamknac przez pomylke
{
  const m = nowyMenedzer();
  const id = m.nowaKarta('https://przypieta.example/');
  m.przypnij(id);
  const przed = m.karty.size;
  m.zamknijKarte(id);
  assert.equal(m.karty.size, przed, 'przypieta karta zostaje');
  ok('przypieta karta wymaga najpierw odpiecia');
}

// --- 3b. Duplikaty: z kazdego adresu zostaje jedna karta
{
  const m = nowyMenedzer();
  const a = m.nowaKarta('https://a.example/');
  m.nowaKarta('https://a.example/');
  const b = m.nowaKarta('https://b.example/');
  m.nowaKarta('https://a.example/');
  const przypieta = m.nowaKarta('https://b.example/');
  m.przypnij(przypieta);

  const zamkniete = m.zamknijDuplikaty();
  assert.equal(zamkniete, 2, 'dwa duplikaty adresu a.example');
  assert.ok(m.karty.has(a), 'pierwsza karta adresu zostaje');
  assert.ok(m.karty.has(b), 'karta innego adresu zostaje');
  assert.ok(m.karty.has(przypieta), 'karta przypieta nie jest duplikatem do zamkniecia');
  assert.equal(m.zamknijDuplikaty(), 0, 'powtorzenie nie ma juz czego zamykac');
  ok('zamykanie duplikatow zostawia po jednej karcie na adres');
}

// --- 4. Uklad: podzial, proporcja, uklad poziomy
{
  const m = nowyMenedzer();
  const a = m.nowaKarta('https://a.example/');
  const b = m.nowaKarta('https://b.example/');
  m.przelaczKarte(a);
  assert.equal(m.karty.get(a).widok.granice.width, 1200, 'bez podzialu karta zajmuje calosc');

  // Miedzy widokami zostaje 6 px szczeliny na uchwyt proporcji, wiec polowa
  // obszaru 1200 px to 597 px, a drugi widok zaczyna sie 6 px dalej.
  assert.equal(m.przelaczPodzial(b), true);
  assert.equal(m.karty.get(a).widok.granice.width, 597);
  assert.equal(m.karty.get(b).widok.granice.x, 603);
  assert.equal(m.stanPodzialu().uchwyt.width, 6, 'uchwyt siedzi w szczelinie');
  assert.equal(m.stanPodzialu().uchwyt.x, 597);

  m.proporcjaPodzialu(0.25);
  assert.equal(m.karty.get(a).widok.granice.width, 298);
  m.proporcjaPodzialu(5);
  assert.equal(m.podzialProporcja, 0.8, 'proporcja obcieta do zakresu');

  m.proporcjaPodzialu(0.5);
  m.ukladPodzialu('poziom');
  assert.equal(m.karty.get(a).widok.granice.height, 347);
  assert.equal(m.karty.get(b).widok.granice.y, 100 + 347 + 6);
  assert.equal(m.zamienPodzial(), true);
  assert.equal(m.aktywnaId, b, 'zamiana przestawia karty miejscami');
  ok('uklad podzialu: proporcja, uklad poziomy, zamiana stron');
}

// --- 5. Panel narzedzi zabiera polowe obszaru
{
  const m = nowyMenedzer();
  const a = m.nowaKarta('https://a.example/');
  m.przelaczKarte(a);
  assert.equal(m.przelaczNarzedzia('prawo'), true);
  assert.equal(m.czyNarzedzia(), true);
  assert.equal(m.karty.get(a).widok.granice.width, 600, 'karta oddaje polowe szerokosci');
  assert.equal(m.widokNarzedzi.granice.x, 600);
  assert.equal(m.przelaczNarzedzia('prawo'), false);
  assert.equal(m.czyNarzedzia(), false);
  assert.equal(m.karty.get(a).widok.granice.width, 1200, 'po zamknieciu karta wraca do calosci');
  ok('panel narzedzi dzieli obszar i zwalnia go po zamknieciu');
}

// --- 6. Bufor konsoli i blokada wiersza polecen na lynx://
{
  const m = nowyMenedzer();
  const id = m.nowaKarta('https://strona.example/');
  m.przelaczKarte(id);
  const wc = m.karty.get(id).widok.webContents;
  // Stary ksztalt zdarzenia (kolejne argumenty)...
  wc.emit('console-message', 'error', 'pierwszy blad', 7, 'x.js');
  // ...i nowy (obiekt zdarzenia z polami).
  wc.emitSurowe('console-message', { level: 'warning', message: 'drugi wpis', lineNumber: 9, sourceId: 'y.js' });
  const wpisy = m.konsolaLista();
  assert.equal(wpisy.length, 2, 'oba ksztalty zdarzenia trafiaja do bufora');
  assert.equal(wpisy[0].tekst, 'pierwszy blad');
  assert.equal(wpisy[1].tekst, 'drugi wpis');
  m.konsolaWyczysc();
  assert.equal(m.konsolaLista().length, 0, 'czyszczenie oproznia bufor');

  (async () => {
    const wynik = await m.wykonajSkrypt('2+2');
    assert.equal(wynik.ok, true, 'na stronie WWW wiersz polecen dziala');

    const wewnetrzna = m.nowaKarta('lynx://ustawienia');
    m.przelaczKarte(wewnetrzna);
    const odmowa = await m.wykonajSkrypt('2+2');
    assert.equal(odmowa.ok, false);
    assert.match(String(odmowa.blad), /lynx:\/\//);
    ok('bufor konsoli i blokada wiersza polecen na stronach lynx://');

    // --- 7. Odtworzenie sesji i przelaczenie kontekstu
    const m2 = nowyMenedzer();
    m2.nowaKarta('https://stara-1.example/');
    m2.nowaKarta('https://stara-2.example/');
    const ile = m2.odtworzSesje([
      { url: 'https://nowa-1.example/' },
      { url: 'https://nowa-2.example/' },
    ]);
    assert.equal(ile, 2);
    assert.equal(m2.kolejnosc.length, 4, 'domyslnie karty sie dokladaja');
    const zamkniete = m2.zamknijPozaOdtworzonymi();
    assert.equal(zamkniete, 2);
    assert.equal(m2.kolejnosc.length, 2, 'przelaczenie kontekstu zostawia tylko zestaw przestrzeni');
    ok('odtworzenie sesji i przelaczenie kontekstu przestrzeni');

    console.log('\nkarty.test.js: ' + zaliczone + ' sprawdzen OK');
  })().catch((blad) => {
    console.error('BLAD TESTU:', blad);
    process.exit(1);
  });
}
