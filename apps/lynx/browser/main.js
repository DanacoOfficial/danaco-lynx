// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - proces glowny (main process)
// Powloka przegladarki na silniku Chromium poprzez Electron.
// Architektura: BaseWindow + WebContentsView (powloka UI + widoki kart).
'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app,
  BaseWindow,
  WebContentsView,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  MenuItem,
  nativeTheme,
  screen,
  session,
  shell,
  webContents,
} = require('electron');

const ustawienia = require('./ustawienia');
const protokol = require('./protokol');
const certyfikaty = require('./certyfikaty');
const rozszerzenia = require('./rozszerzenia');
const hasla = require('./hasla');
const historia = require('./historia');
const zakladki = require('./zakladki');
const pobierania = require('./pobierania');
const siec = require('./siec');
const aplikacje = require('./aplikacje');
const uslugi = require('./uslugi');
const konta = require('./konta');
const pulpit = require('./pulpit');
const grupy = require('./grupy');
const przestrzenie = require('./przestrzenie');
const notatki = require('./notatki');
const zrzuty = require('./zrzuty');
const blokada = require('./blokada');
const uprawnienia = require('./uprawnienia');
const daneWitryn = require('./dane-witryn');
const mieszanaTresc = require('./mieszana-tresc');
const zadania = require('./zadania');
const zakladkiPliki = require('./zakladki-pliki');
const czytnik = require('./czytnik');
const dane = require('./dane');
const favikony = require('./favikony');
const menuStrony = require('./menu-strony');
const { MenedzerKart } = require('./karty');
const { KlientAI } = require('./ai-rdzen');
const { dziennik } = require('./dziennik');
const dz = dziennik('main');

// Stale ukladu okna
// Wysokosci wierszy paska. Zwykla i zwarta gestosc MUSZA zgadzac sie z wartosciami
// tokenow w ui/styl.css - proces glowny wycina obszar kart z tych samych liczb.
const WYSOKOSCI = {
  zwykla: { kart: 38, adresu: 46, zakladek: 32 },
  zwarta: { kart: 32, adresu: 38, zakladek: 26 },
};
const SZEROKOSC_PANELU = 400; // panel Danaco AI (px)
/** Po tylu milisekundach czyscimy skopiowane haslo ze schowka. */
const CZAS_SCHOWKA_MS = 30000;
const WYSOKOSC_KONSOLI = 260; // dok konsoli i inspekcji (px)
const SZEROKOSC_KART_PIONOWO = 240; // kolumna kart przy pasku pionowym (px)
/** Odstep sprawdzania kart do uspienia. */
const ODSTEP_USPIANIA_MS = 5 * 60 * 1000;
/** Co ile zapisujemy sesje w tle - zamkniecie programu to nie jedyny koniec. */
const ODSTEP_ZAPISU_SESJI_MS = 30 * 1000;

/** Laczna wysokosc paska gornego z uwzglednieniem paska zakladek. */
function wysokoscPaska() {
  const w = WYSOKOSCI[ustawienia.pobierz('gestoscInterfejsu')] || WYSOKOSCI.zwykla;
  // Pasek pionowy zabiera wiersz kart z gory i przenosi go do kolumny z lewej.
  const wierszKart = ustawienia.pobierz('kartyPionowo') === true ? 0 : w.kart;
  // Pasek zakladek bez zakladek nie ma czego pokazac, wiec nie zabiera wiersza
  // z obszaru strony. Wraca sam, gdy pojawi sie pierwsza zakladka.
  const paskaWlaczony = ustawienia.pobierz('paskaZakladek') !== false;
  const czyJakiesZakladki = zakladki.lista().length > 0;
  return wierszKart + w.adresu + (paskaWlaczony && czyJakiesZakladki ? w.zakladek : 0);
}

/** Wysokosc paska znajdowania (px) - tyle powloka zabiera stronie. */
const WYSOKOSC_ZNAJDZ = 52;
/** Czy pasek znajdowania jest otwarty (powloka melduje to z renderera). */
let znajdzOtwarty = false;

/** @type {BaseWindow|null} */ let okno = null;
/** @type {WebContentsView|null} */ let widokUI = null;
/** @type {MenedzerKart|null} */ let karty = null;
/** @type {KlientAI|null} */ let ai = null;
/** @type {import('electron').Session|null} */ let sesjaPrywatna = null;
/** Sesja Chromium konta aktywnego (ciasteczka i magazyny osobno per konto). */
/** @type {import('electron').Session|null} */ let sesjaKonta = null;
let panelOtwarty = false;
/** Dok konsoli u dolu okna (panel inspekcji strony). */
let konsolaOtwarta = false;
/** Strona zazadala pelnego ekranu (odtwarzacz wideo) - pasek i panel znikaja. */
let pelnyEkranStrony = false;
let timerUspiania = null;
let timerSesji = null;
let ostatniZapisSesji = '';

/** Przekazuje zdarzenie strumienia rdzenia AI do powloki UI. */
function wyslijAiDoUI(zdarzenie) {
  if (widokUI && !widokUI.webContents.isDestroyed()) {
    widokUI.webContents.send('ai:zdarzenie', zdarzenie);
  }
}

// Schemat lynx:// musi byc zarejestrowany jako uprzywilejowany PRZED app.ready.
protokol.zarejestrujSchemat();

// Uklad: rozmieszczenie widoku UI oraz widokow kart w oknie.
function rozmiesc() {
  if (!okno || !widokUI || !karty) return;
  const [szer, wys] = okno.getContentSize();

  // Pelny ekran strony: karta zajmuje cale okno, pasek i panel znikaja.
  if (pelnyEkranStrony) {
    widokUI.setBounds({ x: 0, y: 0, width: szer, height: wys });
    karty.ustawObszar({ x: 0, y: 0, width: szer, height: wys });
    return;
  }

  // Widok UI (pasek + panel) pokrywa cale okno; widoki kart leza NAD nim,
  // wyciete tak, by pasek u gory i panel z prawej pozostaly widoczne.
  widokUI.setBounds({ x: 0, y: 0, width: szer, height: wys });

  const szerPanelu = panelOtwarty ? SZEROKOSC_PANELU : 0;
  // Pasek znajdowania lezy pod paskiem gornym, a widoki kart sa NAD powloka -
  // bez oddania mu wiersza chowalby sie za strona.
  const wysZnajdz = znajdzOtwarty ? WYSOKOSC_ZNAJDZ : 0;
  const wysKonsoli = konsolaOtwarta ? Math.min(WYSOKOSC_KONSOLI, Math.floor(wys / 2)) : 0;
  const szerKart = ustawienia.pobierz('kartyPionowo') === true ? SZEROKOSC_KART_PIONOWO : 0;
  const yGorny = wysokoscPaska() + wysZnajdz;
  karty.ustawObszar({
    x: szerKart,
    y: yGorny,
    width: Math.max(0, szer - szerPanelu - szerKart),
    height: Math.max(0, wys - yGorny - wysKonsoli),
  });
  wyslijUchwytPodzialu();
}

/** Powloka rysuje uchwyt podzialu w szczelinie miedzy widokami kart. */
function wyslijUchwytPodzialu() {
  if (!widokUI || widokUI.webContents.isDestroyed() || !karty) return;
  const stan = karty.stanPodzialu();
  widokUI.webContents.send('ui:podzial-uchwyt', {
    uchwyt: stan.wlaczony ? stan.uchwyt : null,
    uklad: stan.uklad,
  });
}

// Przeciaganie proporcji podzialu. Kursor zaraz po chwyceniu wchodzi nad widok
// karty, gdzie powloka nie dostaje juz zdarzen myszy - polozenie czytamy wiec
// z ekranu w procesie glownym, a koniec zglasza powloka albo puszczony przycisk.
let zegarPodzialu = null;
let odpiecieMyszy = [];

function zakonczPrzeciaganiePodzialu() {
  if (zegarPodzialu) clearInterval(zegarPodzialu);
  zegarPodzialu = null;
  for (const odepnij of odpiecieMyszy) odepnij();
  odpiecieMyszy = [];
  wyslijUchwytPodzialu();
}

/** Puszczony przycisk myszy nad widokiem karty tez konczy przeciaganie. */
function sledzPuszczenieMyszy() {
  for (const zawartosc of webContents.getAllWebContents()) {
    if (zawartosc.isDestroyed()) continue;
    const sluchacz = (_zd, zdarzenie) => {
      if (zdarzenie && zdarzenie.type === 'mouseUp') zakonczPrzeciaganiePodzialu();
    };
    zawartosc.on('input-event', sluchacz);
    odpiecieMyszy.push(() => {
      if (!zawartosc.isDestroyed()) zawartosc.removeListener('input-event', sluchacz);
    });
  }
}

function zacznijPrzeciaganiePodzialu() {
  if (!okno || !karty || !karty.stanPodzialu().wlaczony) return false;
  zakonczPrzeciaganiePodzialu();
  zegarPodzialu = setInterval(() => {
    if (!okno || okno.isDestroyed() || !karty.stanPodzialu().wlaczony) {
      zakonczPrzeciaganiePodzialu();
      return;
    }
    const kursor = screen.getCursorScreenPoint();
    const ramka = okno.getContentBounds();
    const obszar = karty.obszar || { x: 0, y: 0, width: ramka.width, height: ramka.height };
    const stan = karty.stanPodzialu();
    const udzial = stan.uklad === 'poziom'
      ? (kursor.y - ramka.y - obszar.y) / Math.max(1, obszar.height)
      : (kursor.x - ramka.x - obszar.x) / Math.max(1, obszar.width);
    karty.proporcjaPodzialu(udzial);
    wyslijUchwytPodzialu();
  }, 30);
  sledzPuszczenieMyszy();
  return true;
}

/** Pelny ekran okna (F11) - niezalezny od pelnego ekranu zadanego przez strone. */
function przelaczPelnyEkran() {
  if (!okno) return;
  okno.setFullScreen(!okno.isFullScreen());
}

/** Otwiera/zamyka dok konsoli; obszar kart kurczy sie o jego wysokosc. */
function przelaczKonsole(wymus) {
  konsolaOtwarta = typeof wymus === 'boolean' ? wymus : !konsolaOtwarta;
  rozmiesc();
  if (widokUI) widokUI.webContents.send('ui:konsola-panel', { otwarta: konsolaOtwarta });
  return konsolaOtwarta;
}

/**
 * Podpina moduly danych do katalogu aktywnego konta. Wywolywane przy starcie
 * i po kazdym przelaczeniu konta - kazde konto ma wlasne zakladki, historie,
 * notatki, hasla, przestrzenie i aplikacje witryn.
 */
function wczytajDaneKonta() {
  const katalog = konta.katalogKonta();
  if (!katalog) return;
  // Sesja Chromium konta: wlasne ciasteczka, magazyny i pamiec podreczna.
  // Konto glowne zostaje na sesji domyslnej, zeby zalogowania sprzed
  // wprowadzenia kont nie przepadly (audyt 16.09.2026).
  const aktywne = konta.aktywne();
  const idKonta = aktywne ? aktywne.id : 'domyslne';
  if (idKonta === 'domyslne') {
    sesjaKonta = null;
  } else {
    sesjaKonta = session.fromPartition('persist:konto-' + idKonta);
    blokada.podepnijSesje(sesjaKonta);
    mieszanaTresc.podepnijSesje(sesjaKonta);
    uprawnienia.podepnijSesje(sesjaKonta);
    siec.podepnijSesje(sesjaKonta);
    pobierania.podepnijSesje(sesjaKonta);
  }
  ustawPisownie(sesjaKonta || session.defaultSession);
  // Zapis historii jest odlozony - przed zmiana katalogu trzeba go domknac,
  // inaczej wpisy poprzedniego konta trafilyby do pliku nowego.
  if (typeof historia.utrwalTeraz === 'function') historia.utrwalTeraz();
  historia.inicjuj(katalog);
  zakladki.inicjuj(katalog);
  grupy.inicjuj(katalog);
  przestrzenie.inicjuj(katalog);
  notatki.inicjuj(katalog);
  zrzuty.inicjuj(katalog);
  hasla.inicjuj(katalog);
  aplikacje.inicjuj(katalog);
  pulpit.inicjuj(katalog);
  MenedzerKart.inicjujPowiekszenia(katalog);

  // Zarzadzanie kartami per konto: wartosc konta nadpisuje ustawienie globalne,
  // a pusta zostawia je nietkniete. Przelaczenie konta wchodzi natychmiast,
  // bo uklad okna czyta ustawienia przy kazdym rozmieszczeniu.
  const kartyKonta = (aktywne && aktywne.personalizacja && aktywne.personalizacja.karty) || {};
  const zmiany = {};
  if (kartyKonta.pionowo === 'tak' || kartyKonta.pionowo === 'nie') {
    zmiany.kartyPionowo = kartyKonta.pionowo === 'tak';
  }
  if (kartyKonta.uspianie === 'tak' || kartyKonta.uspianie === 'nie') {
    zmiany.uspianieKart = kartyKonta.uspianie === 'tak';
  }
  if (Object.keys(zmiany).length) {
    ustawienia.zapisz(zmiany);
    doUI('ui:ustawienia-zmiana', ustawienia.pobierzWszystkie());
    rozmiesc();
  }
}

function przelaczPanel(wymus) {
  panelOtwarty = typeof wymus === 'boolean' ? wymus : !panelOtwarty;
  rozmiesc();
  if (widokUI) widokUI.webContents.send('ui:panel', { otwarty: panelOtwarty });
}

// Rozglaszanie zdarzenia do powloki UI i stron wewnetrznych lynx://.
// BEZPIECZENSTWO: kanaly niosa dane osobiste (zakladki, konto, ustawienia),
// wiec nie moga trafiac do rendererow stron WWW - brak nasluchu po tamtej
// stronie nie jest zabezpieczeniem (audyt 17.09.2026).
function rozglos(kanal, dane) {
  for (const wc of webContents.getAllWebContents()) {
    if (rendererWewnetrzny(wc)) wc.send(kanal, dane);
  }
}

/** Powloka UI (wczytana z pliku) albo strona wewnetrzna lynx://. */
function rendererWewnetrzny(wc) {
  if (!wc || wc.isDestroyed()) return false;
  if (widokUI && !widokUI.webContents.isDestroyed() && wc === widokUI.webContents) return true;
  try { return /^lynx:\/\//i.test(wc.getURL() || ''); } catch { return false; }
}

/** Ramka nadawcy nalezy do powloki albo do strony lynx://. */
function ramkaZaufana(zdarzenie) {
  const ramka = zdarzenie && zdarzenie.senderFrame;
  if (ramka && /^lynx:\/\//i.test(ramka.url || '')) return true;
  return Boolean(zdarzenie && widokUI && !widokUI.webContents.isDestroyed()
    && zdarzenie.sender === widokUI.webContents);
}

// BEZPIECZENSTWO: kanaly hasel, konsoli, rozszerzen i eksportu danych przyjmuja
// wywolanie tylko od powloki i stron lynx://. Sam preload stron WWW ich nie
// wystawia, ale wstrzykniety skrypt siegal do ipcRenderer (audyt 17.09.2026).
function obsluzWewnetrzny(kanal, funkcja) {
  ipcMain.handle(kanal, (zdarzenie, ...argumenty) => {
    if (!ramkaZaufana(zdarzenie)) {
      return { ok: false, blad: 'Kanal dostepny tylko dla stron Lynx.' };
    }
    return funkcja(zdarzenie, ...argumenty);
  });
}

function doUI(kanal, dane) {
  if (widokUI && !widokUI.webContents.isDestroyed()) widokUI.webContents.send(kanal, dane);
}

/** Rozglasza aktualny stan zakladek (pasek w powloce + strona lynx://zakladki). */
/** Zapisuje sesje, gdy zestaw kart rozni sie od ostatnio zapisanego. */
function zapiszSesjeJesliSieZmienila(wymus) {
  if (!karty || ustawienia.pobierz('przywracajSesje') === false) return;
  const pozycje = karty.zrzucSesje();
  const odcisk = JSON.stringify(pozycje);
  if (!wymus && odcisk === ostatniZapisSesji) return;
  ostatniZapisSesji = odcisk;
  przestrzenie.zapiszOstatniaSesje(pozycje);
}

function rozglosZakladki() {
  rozglos('zakladki:zmiana', zakladki.lista());
  // Pierwsza zakladka rozwija pasek, ostatnia go zwija - obszar kart musi
  // zostac przeliczony, inaczej widok karty zaslania pasek albo zostawia luke.
  rozmiesc();
}

/** Przelacza zakladke dla aktywnej karty (skrot Ctrl+D / gwiazdka). */
/** Otwiera karty z sesji poprzedniego uruchomienia (menu i paleta). */
/** Drukowanie na drukarce systemowej - okno wyboru pokazuje Chromium. */
/**
 * Otwiera plik z dysku w nowej karcie. Omniboks schematu `file:` nie
 * przepuszcza (wklejony adres moze byc cudzy), ale plik wskazany przez
 * Operatora w oknie systemowym to jego wlasna decyzja - stad osobna droga.
 */
async function otworzPlikZDysku() {
  if (!okno || !karty) return { ok: false };
  const wybor = await dialog.showOpenDialog(okno, {
    title: 'Otwórz plik w karcie',
    properties: ['openFile'],
    filters: [
      { name: 'Strony i dokumenty', extensions: ['html', 'htm', 'pdf', 'txt', 'md', 'json', 'xml', 'svg'] },
      { name: 'Obrazy', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
      { name: 'Wszystkie pliki', extensions: ['*'] },
    ],
  });
  if (wybor.canceled || !wybor.filePaths.length) return { ok: false, anulowano: true };
  const adres = pathToFileURL(wybor.filePaths[0]).href;
  karty.nowaKarta(adres);
  return { ok: true, adres };
}

/**
 * Otwiera w karcie plik upuszczony na pasek powloki. Sciezka pochodzi
 * z upuszczenia, nie z tresci strony, ale i tak sprawdzamy, czy wskazuje
 * istniejacy plik - katalog albo byle ciag nie ma prawa trafic do karty.
 */
function otworzSciezkeWKarcie(sciezka) {
  const s = String(sciezka || '');
  if (!s || !karty) return { ok: false, blad: 'Brak ścieżki pliku.' };
  try {
    if (!require('node:fs').statSync(s).isFile()) return { ok: false, blad: 'To nie jest plik.' };
  } catch {
    return { ok: false, blad: 'Nie ma takiego pliku.' };
  }
  const adres = pathToFileURL(s).href;
  karty.nowaKarta(adres);
  return { ok: true, adres };
}

/**
 * Slownik pisowni sesji. Electron domyslnie wlacza pisownie po angielsku
 * i sam sciaga slownik z sieci - tutaj o jezykach (albo o wylaczeniu
 * calosci) decyduje ustawienie Operatora, nie domyslna wartosc silnika.
 */
function ustawPisownie(ses) {
  if (!ses || typeof ses.setSpellCheckerLanguages !== 'function') return;
  const jezyki = ustawienia.jezykiPisowni();
  try {
    if (typeof ses.setSpellCheckerEnabled === 'function') {
      ses.setSpellCheckerEnabled(jezyki.length > 0);
    }
    if (jezyki.length) ses.setSpellCheckerLanguages(jezyki);
  } catch (blad) {
    dz.ostrzezenie('slownik pisowni:', blad.message);
  }
}

function drukujAktywna() {
  const wc = karty && karty.aktywnaTresc();
  if (!wc) return;
  wc.print({ silent: false, printBackground: true }, (udalo, powod) => {
    if (udalo) return;
    // 'cancelled' to decyzja uzytkownika, nie awaria - nie zawracamy nim glowy.
    if (powod && powod !== 'cancelled') {
      doUI('ui:powiadomienie', { rodzaj: 'blad', tekst: 'Drukowanie: ' + powod });
    }
  });
}

function przywrocPoprzedniaSesje() {
  const p = przestrzenie.poprzedniaSesja();
  if (!karty || !p || !Array.isArray(p.karty) || !p.karty.length) return 0;
  return karty.odtworzSesje(p.karty);
}

/**
 * Zapis biezacej strony na dysk (kompletny HTML z zasobami). Katalog i nazwe
 * wybiera Operator - to jego plik, nie element profilu przegladarki.
 */
async function zapiszStroneNaDysk(sciezkaZgory) {
  const wc = karty && karty.aktywnaTresc();
  if (!wc || !okno) return { ok: false, blad: 'Brak aktywnej strony.' };
  // Sciezka podana z gory pomija okno dialogowe - tej drogi uzywa przeglad
  // maszynowy, bo okna systemowego nie da sie obsluzyc bez czlowieka.
  if (sciezkaZgory) {
    try {
      await wc.savePage(String(sciezkaZgory), 'HTMLComplete');
      return { ok: true, sciezka: String(sciezkaZgory) };
    } catch (blad) {
      return { ok: false, blad: 'Zapis nie powiódł się: ' + blad.message };
    }
  }
  let nazwa = 'strona';
  try {
    const adres = new URL(wc.getURL());
    nazwa = (adres.hostname || 'strona').replace(/[^a-z0-9.-]+/gi, '-');
  } catch { /* adres wewnetrzny albo puste */ }
  const wybor = await dialog.showSaveDialog(okno, {
    title: 'Zapisz stronę',
    defaultPath: path.join(app.getPath('downloads'), nazwa + '.html'),
    filters: [{ name: 'Strona HTML', extensions: ['html'] }],
  });
  if (wybor.canceled || !wybor.filePath) return { ok: false, anulowano: true };
  try {
    await wc.savePage(wybor.filePath, 'HTMLComplete');
    return { ok: true, sciezka: wybor.filePath };
  } catch (blad) {
    return { ok: false, blad: 'Zapis nie powiódł się: ' + blad.message };
  }
}

function przelaczZakladkeAktywnej() {
  if (!karty) return;
  const info = karty.aktywnaInfo();
  if (!info) return;
  zakladki.przelacz(info.url, info.tytul);
  rozglosZakladki();
  karty.wyslijStan(); // odswiez gwiazdke w pasku adresu
}

/**
 * Sprowadza tekst do postaci porownawczej: male litery, bez polskich ogonkow.
 * Operator pisze bez diakrytyki ("zakladki"), a wpisy maja pelna pisownie.
 * Odpowiednik ui/moduly/dopasowanie.js po stronie procesu glownego.
 */
function bezDiakrytyki(tekst) {
  return String(tekst || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0142/g, 'l')
    .replace(/\u0141/g, 'L')
    .toLowerCase();
}

/**
 * Zlecenie z menu podrecznego strony do panelu Danaco AI. Panel otwiera sie sam,
 * a tresc idzie do niego jako gotowe polecenie z kontekstem - bez tego operator
 * musialby kopiowac zaznaczenie recznie.
 */
async function zlecPanelowiAI(fraza, wc, tryb) {
  przelaczPanel(true);
  const zrodlo = wc && !wc.isDestroyed() ? wc : (karty && karty.aktywnaTresc());
  if (!zrodlo) return;
  // PRYWATNOSC: menu podreczne karty prywatnej nie przekazuje tresci modelowi.
  if (karty && karty.czyAktywnaPrywatna()) {
    doUI('ui:powiadomienie', {
      rodzaj: 'blad',
      tekst: 'Treść karty prywatnej nie jest wysyłana do Danaco AI.',
    });
    return;
  }
  if (fraza) {
    doUI('ui:zlecenie-ai', {
      polecenie: (tryb === 'tlumacz'
        ? 'Przetłumacz ten fragment na polski. Podaj samo tłumaczenie:\n\n'
        : 'Wyjaśnij ten fragment prostym językiem:\n\n') + fraza,
      url: zrodlo.getURL(),
      tytul: zrodlo.getTitle(),
    });
    return;
  }
  const wyciag = await czytnik.wyciagnij(zrodlo);
  if (!wyciag.ok) { doUI('ui:powiadomienie', { rodzaj: 'blad', tekst: wyciag.blad }); return; }
  doUI('ui:zlecenie-ai', {
    polecenie: 'Streść tę stronę w punktach: teza główna, najważniejsze fakty i wnioski.',
    url: wyciag.url,
    tytul: wyciag.tytul,
    tekst: wyciag.tekst,
  });
}

/** Ustawia motyw natywny zgodnie z ustawieniem aplikacji. */
function zastosujMotyw() {
  const motyw = ustawienia.pobierz('motyw');
  nativeTheme.themeSource = motyw === 'jasny' ? 'light'
    : motyw === 'systemowy' ? 'system' : 'dark';
}

// Tworzenie glownego okna przegladarki.
function utworzOkno() {
  okno = new BaseWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    title: 'Danaco Lynx',
    backgroundColor: '#0B1120',
  });

  // Widok powloki UI (pasek kart, omnibox, panel Danaco AI).
  widokUI = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,   // BEZPIECZENSTWO: izolacja kontekstu
      nodeIntegration: false,   // BEZPIECZENSTWO: brak Node w rendererze
      sandbox: true,
    },
  });
  // Powloka musi byc przezroczysta: lezy pod widokami kart, a przy otwartym
  // menu wchodzi na wierzch - z wlasnym tlem zakrywalaby wtedy strone.
  if (typeof widokUI.setBackgroundColor === 'function') {
    widokUI.setBackgroundColor('#00000000');
  }
  okno.contentView.addChildView(widokUI);
  widokUI.webContents.loadFile(path.join(__dirname, 'ui', 'index.html'));

  // Menedzer kart - widoki WebContentsView dodawane NAD widokiem UI.
  karty = new MenedzerKart(okno, widokUI, {
    preloadKarty: path.join(__dirname, 'preload-karta.js'),
    sesjaPrywatna,
    // Menedzer kart pyta o sesje przy KAZDEJ nowej karcie - po przelaczeniu
    // konta kolejne karty ida na jego sesje.
    sesjaKonta: () => sesjaKonta,
    naPelnyEkranStrony: (wlaczony) => {
      pelnyEkranStrony = wlaczony;
      rozmiesc();
      doUI('ui:pelny-ekran', { wlaczony });
    },
    podepnijMenuStrony: (wc) => menuStrony.podepnij(wc, {
      nowaKarta: (url, opcje) => karty && karty.nowaKarta(url, opcje || {}),
      doAI: (fraza, zrodlo, tryb) => zlecPanelowiAI(fraza, zrodlo, tryb),
      powiadom: (tekst) => doUI('ui:powiadomienie', { rodzaj: 'sukces', tekst }),
      konsola: () => przelaczKonsole(true),
      podzial: (id) => karty && karty.przelaczPodzial(id != null ? Number(id) : null),
      zakladka: () => przelaczZakladkeAktywnej(),
      zrzut: () => zrzuty.zrzut(karty && karty.aktywnaTresc(), { pelna: true }),
      zapiszStrone: () => zapiszStroneNaDysk(),
      pdf: () => zrzuty.doPdf(karty && karty.aktywnaTresc()),
    }),
    // Zamkniecie karty zwalnia jej bufor podgladu sieci.
    zwolnijBufory: (idTresci) => siec.wyczysc(idTresci),
  });

  // Menu podreczne POWLOKI: pasek adresu, pola panelu AI i wiersz konsoli.
  // Bez niego prawy przycisk w omniboksie nic nie robil - a wklejenie adresu
  // mysza to pierwsza rzecz, ktorej operator probuje.
  widokUI.webContents.on('context-menu', (_zd, dane) => {
    const menu = new Menu();
    const dodaj = (opcje) => menu.append(new MenuItem(opcje));
    if (dane.isEditable) {
      dodaj({ label: 'Cofnij', role: 'undo' });
      dodaj({ label: 'Ponów', role: 'redo' });
      menu.append(new MenuItem({ type: 'separator' }));
      dodaj({ label: 'Wytnij', role: 'cut', enabled: dane.editFlags.canCut });
      dodaj({ label: 'Kopiuj', role: 'copy', enabled: dane.editFlags.canCopy });
      dodaj({ label: 'Wklej', role: 'paste', enabled: dane.editFlags.canPaste });
      dodaj({ label: 'Wklej i przejdź', enabled: dane.editFlags.canPaste, click: () => {
        const tekst = clipboard.readText().trim();
        if (tekst && karty) karty.nawiguj(tekst);
      } });
      menu.append(new MenuItem({ type: 'separator' }));
      dodaj({ label: 'Zaznacz wszystko', role: 'selectAll' });
    } else if (dane.selectionText) {
      dodaj({ label: 'Kopiuj', role: 'copy' });
    } else {
      dodaj({ label: 'Nowa karta', click: () => karty && karty.nowaKarta('lynx://start') });
      dodaj({ label: 'Odśwież stronę', click: () => karty && karty.odswiez() });
      menu.append(new MenuItem({ type: 'separator' }));
      dodaj({ label: 'Konsola strony', click: () => przelaczKonsole(true) });
      dodaj({ label: 'Ustawienia', click: () => karty && karty.nowaKarta('lynx://ustawienia') });
    }
    menu.popup();
  });

  // Widok UI laduje sie asynchronicznie - po KAZDYM zaladowaniu dosylamy biezacy
  // stan. Nasluch jednorazowy zostawial pusty pasek kart po przeladowaniu powloki
  // (recznym albo po awarii renderera).
  widokUI.webContents.on('did-finish-load', () => {
    if (karty) karty.wyslijStan();
    doUI('ui:ustawienia-zmiana', ustawienia.pobierzWszystkie());
    doUI('ui:panel', { otwarty: panelOtwarty });
    rozglosZakladki();
  });

  okno.on('resize', rozmiesc);
  okno.on('enter-full-screen', rozmiesc);
  okno.on('leave-full-screen', rozmiesc);
  okno.on('close', () => zapiszSesjeJesliSieZmienila(true));
  okno.on('closed', () => { okno = null; widokUI = null; karty = null; });

  rozmiesc();

  // Sesja poprzedniego uruchomienia idzie na bok, zanim nadpisze ja biezaca.
  przestrzenie.odlozPoprzedniaSesje();

  // Przywrocenie sesji albo czysta karta startowa.
  const ostatnia = ustawienia.pobierz('przywracajSesje') !== false
    ? przestrzenie.ostatniaSesja() : null;
  if (ostatnia && Array.isArray(ostatnia.karty) && ostatnia.karty.length) {
    karty.odtworzSesje(ostatnia.karty);
  } else {
    karty.nowaKarta(ustawienia.pobierz('stronaStartowa') || 'lynx://start');
  }
}

// Menu aplikacji: skroty klawiszowe niezalezne od tego, ktory widok ma fokus.
function zbudujMenu() {
  const otworz = (adres) => () => karty && karty.nowaKarta(adres);
  const szablon = [
    {
      label: 'Plik',
      submenu: [
        { label: 'Nowa karta', accelerator: 'CmdOrCtrl+T', click: otworz('lynx://start') },
        {
          label: 'Nowa karta prywatna',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => karty && karty.nowaKarta('lynx://start', { prywatna: true }),
        },
        {
          label: 'Otwórz plik…',
          accelerator: 'CmdOrCtrl+O',
          click: () => otworzPlikZDysku(),
        },
        { label: 'Zamknij kartę', accelerator: 'CmdOrCtrl+W', click: () => karty && karty.zamknijAktywna() },
        {
          label: 'Przywróć zamkniętą kartę',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => karty && karty.przywrocZamknieta(),
        },
        { type: 'separator' },
        { label: 'Dodaj/usuń zakładkę', accelerator: 'CmdOrCtrl+D', click: () => przelaczZakladkeAktywnej() },
        {
          label: 'Następne konto',
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => {
            const spis = konta.lista();
            if (spis.length < 2) {
              doUI('ui:powiadomienie', { rodzaj: 'zwykle', tekst: 'Jest tylko jedno konto.' });
              return;
            }
            const teraz = spis.findIndex((k) => k.aktywne);
            const nastepne = spis[(teraz + 1) % spis.length];
            const wynik = konta.przelacz(nastepne.id);
            if (!wynik.ok) return;
            // Ta sama droga, co przelaczenie ze strony kont: dane konta od nowa,
            // powloka odswieza zakladki i personalizacje, karta wraca na start.
            wczytajDaneKonta();
            rozglos('ui:konto', konta.aktywne());
            rozglosZakladki();
            if (karty) karty.nowaKarta(ustawienia.pobierz('stronaStartowa') || 'lynx://start');
            doUI('ui:powiadomienie', { rodzaj: 'sukces', tekst: 'Konto: ' + nastepne.nazwa });
          },
        },
        {
          label: 'Pasek zakładek',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => {
            const teraz = ustawienia.pobierz('paskaZakladek') !== false;
            const wynik = ustawienia.zapisz({ paskaZakladek: !teraz });
            rozmiesc();
            doUI('ui:ustawienia-zmiana', wynik);
          },
        },
        {
          label: 'Drukuj…',
          accelerator: 'CmdOrCtrl+P',
          click: () => drukujAktywna(),
        },
        {
          label: 'Zapisz stronę…',
          accelerator: 'CmdOrCtrl+S',
          click: async () => {
            const wynik = await zapiszStroneNaDysk();
            if (wynik.anulowano) return;
            doUI('ui:powiadomienie', wynik.ok
              ? { rodzaj: 'sukces', tekst: 'Zapisano stronę: ' + wynik.sciezka }
              : { rodzaj: 'blad', tekst: wynik.blad });
          },
        },
        {
          label: 'Zapisz stronę do PDF',
          accelerator: 'CmdOrCtrl+Alt+P',
          click: async () => {
            const wynik = await zrzuty.doPdf(karty && karty.aktywnaTresc());
            doUI('ui:powiadomienie', wynik.ok
              ? { rodzaj: 'sukces', tekst: 'Zapisano PDF: ' + wynik.wpis.nazwa }
              : { rodzaj: 'blad', tekst: wynik.blad });
          },
        },
        {
          label: 'Zrzut strony',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: async () => {
            const wynik = await zrzuty.zrzut(karty && karty.aktywnaTresc(), { pelna: true });
            doUI('ui:powiadomienie', wynik.ok
              ? { rodzaj: 'sukces', tekst: 'Zapisano zrzut: ' + wynik.wpis.nazwa }
              : { rodzaj: 'blad', tekst: wynik.blad });
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Zakończ' },
      ],
    },
    {
      label: 'Edycja',
      submenu: [
        { role: 'undo', label: 'Cofnij' },
        { role: 'redo', label: 'Ponów' },
        { type: 'separator' },
        { role: 'cut', label: 'Wytnij' },
        { role: 'copy', label: 'Kopiuj' },
        { role: 'paste', label: 'Wklej' },
        { role: 'selectAll', label: 'Zaznacz wszystko' },
        { type: 'separator' },
        {
          label: 'Znajdź na stronie',
          accelerator: 'CmdOrCtrl+F',
          click: () => doUI('ui:otworz-znajdz'),
        },
        {
          label: 'Paleta poleceń',
          accelerator: 'CmdOrCtrl+K',
          click: () => doUI('ui:otworz-palete'),
        },
        {
          label: 'Pasek adresu',
          accelerator: 'CmdOrCtrl+L',
          click: () => doUI('ui:fokus-adres'),
        },
        {
          label: 'Wyszukiwarka kart',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => doUI('ui:otworz-karty'),
        },
        { type: 'separator' },
        {
          // Odsylacz w postaci [tytul](adres) - tak wkleja sie strone do pisma
          // i do notatki, bez recznego sklejania tytulu z adresem.
          label: 'Kopiuj stronę jako odsyłacz',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => {
            const wc = karty && karty.aktywnaTresc();
            if (!wc) return;
            const tytul = String(wc.getTitle() || wc.getURL()).replace(/[[\]]/g, ' ').trim();
            clipboard.writeText('[' + tytul + '](' + wc.getURL() + ')');
            doUI('ui:powiadomienie', { rodzaj: 'sukces', tekst: 'Skopiowano odsyłacz do strony' });
          },
        },
      ],
    },
    {
      label: 'Widok',
      submenu: [
        { label: 'Odśwież', accelerator: 'CmdOrCtrl+R', click: () => karty && karty.odswiez() },
        {
          label: 'Odśwież bez pamięci podręcznej',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => karty && karty.odswiezBezPamieci(),
        },
        { type: 'separator' },
        { label: 'Powiększ', accelerator: 'CmdOrCtrl+Plus', click: () => karty && karty.powiekszenie(null, 1) },
        { label: 'Pomniejsz', accelerator: 'CmdOrCtrl+-', click: () => karty && karty.powiekszenie(null, -1) },
        { label: 'Rozmiar domyślny', accelerator: 'CmdOrCtrl+0', click: () => karty && karty.powiekszenie(null, 0) },
        { type: 'separator' },
        {
          label: 'Tryb czytnika',
          accelerator: 'CmdOrCtrl+Alt+R',
          click: async () => {
            const wynik = await czytnik.wyciagnij(karty && karty.aktywnaTresc());
            if (wynik.ok) karty.nowaKarta('lynx://czytnik');
            else doUI('ui:powiadomienie', { rodzaj: 'blad', tekst: wynik.blad });
          },
        },
        {
          label: 'Widok dzielony',
          accelerator: 'CmdOrCtrl+Alt+S',
          click: () => karty && karty.przelaczPodzial(),
        },
        {
          label: 'Podział: obok siebie / jeden nad drugim',
          accelerator: 'CmdOrCtrl+Alt+U',
          click: () => {
            if (!karty) return;
            const uklad = karty.ukladPodzialu();
            // Powloka przeklada uchwyt tylko na 'ui:podzial-uchwyt' - bez tego
            // pasek zostawal w starej osi (audyt 17.09.2026).
            wyslijUchwytPodzialu();
            doUI('ui:powiadomienie', { rodzaj: 'zwykle',
              tekst: 'Podział: ' + (uklad === 'poziom' ? 'jeden nad drugim' : 'obok siebie') });
          },
        },
        {
          label: 'Zamień strony podziału',
          accelerator: 'CmdOrCtrl+Alt+Z',
          click: () => {
            if (!karty) return;
            const ok = karty.zamienPodzial();
            doUI('ui:powiadomienie', ok
              ? { rodzaj: 'sukces', tekst: 'Zamieniono strony podziału' }
              : { rodzaj: 'blad', tekst: 'Widok dzielony jest wyłączony' });
          },
        },
        { type: 'separator' },
        { label: 'Pełny ekran', accelerator: 'F11', click: () => przelaczPelnyEkran() },
        { label: 'Panel Danaco AI', accelerator: 'CmdOrCtrl+E', click: () => przelaczPanel() },
        { role: 'toggleDevTools', label: 'Narzędzia deweloperskie (powłoka)' },
      ],
    },
    {
      label: 'Karty',
      submenu: [
        { label: 'Następna karta', accelerator: 'CmdOrCtrl+Tab', click: () => karty && karty.przesunFokus(1) },
        { label: 'Poprzednia karta', accelerator: 'CmdOrCtrl+Shift+Tab', click: () => karty && karty.przesunFokus(-1) },
        { type: 'separator' },
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
          label: 'Karta ' + n,
          accelerator: 'CmdOrCtrl+' + n,
          click: () => karty && karty.przelaczIndeks(n),
        })),
        { label: 'Ostatnia karta', accelerator: 'CmdOrCtrl+9', click: () => karty && karty.przelaczIndeks(9) },
      ],
    },
    {
      label: 'Narzędzia',
      submenu: [
        { label: 'Zakładki', accelerator: 'CmdOrCtrl+Shift+O', click: otworz('lynx://zakladki') },
        { label: 'Historia', accelerator: 'CmdOrCtrl+H', click: otworz('lynx://historia') },
        // Ten sam skrot, co w innych przegladarkach - prowadzi na strone
        // historii, gdzie czyszczenie ma zakres i pyta o potwierdzenie.
        { label: 'Wyczyść dane przeglądania…', accelerator: 'CmdOrCtrl+Shift+Delete',
          click: otworz('lynx://historia') },
        { label: 'Pobierania', accelerator: 'CmdOrCtrl+J', click: otworz('lynx://pobierania') },
        { label: 'Notatnik', accelerator: 'CmdOrCtrl+Shift+N', click: otworz('lynx://notatki') },
        { label: 'Zrzuty ekranu', click: otworz('lynx://zrzuty') },
        { label: 'Dane witryn', click: otworz('lynx://dane-witryn') },
        { label: 'Menedżer zadań', accelerator: 'Shift+Esc', click: otworz('lynx://zadania') },
        { label: 'Konta Danaco AI', click: otworz('lynx://ai') },
        { label: 'Przestrzenie robocze', click: otworz('lynx://przestrzenie') },
        { label: 'Przywróć poprzednią sesję', click: () => przywrocPoprzedniaSesje() },
        { type: 'separator' },
        { label: 'Menedżer haseł', click: otworz('lynx://hasla') },
        { label: 'Rozszerzenia', click: otworz('lynx://rozszerzenia') },
        { label: 'Uprawnienia stron', click: otworz('lynx://uprawnienia') },
        { label: 'Tarcza prywatności', click: otworz('lynx://tarcza') },
        { label: 'Wyjątki certyfikatów', click: otworz('lynx://certyfikaty') },
        { type: 'separator' },
        { label: 'Ustawienia', accelerator: 'CmdOrCtrl+,', click: otworz('lynx://ustawienia') },
        { label: 'Skróty klawiszowe', click: otworz('lynx://skroty') },
        { label: 'O programie', click: otworz('lynx://informacje') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(szablon));
}

// Kanaly IPC (renderery -> proces glowny).
function zarejestrujIpc() {
  // Karty
  ipcMain.handle('karta:nowa', (_zd, url, opcje) =>
    karty && karty.nowaKarta(typeof url === 'string' ? url : 'lynx://start', opcje || {}));
  ipcMain.handle('karta:zamknij', (_zd, id) => karty && karty.zamknijKarte(Number(id)));
  ipcMain.handle('karta:zamknij-pozostale', (_zd, id) => karty && karty.zamknijPozostale(Number(id)));
  ipcMain.handle('karta:zamknij-na-prawo', (_zd, id) => karty && karty.zamknijNaPrawo(Number(id)));
  ipcMain.handle('karta:zamknij-na-lewo', (_zd, id) => karty && karty.zamknijNaLewo(Number(id)));
  ipcMain.handle('karta:przesun-fokus', (_zd, krok) => karty && karty.przesunFokus(Number(krok) < 0 ? -1 : 1));
  ipcMain.handle('karta:zamknij-duplikaty', () => (karty ? karty.zamknijDuplikaty() : 0));
  ipcMain.handle('karta:przywroc', () => karty && karty.przywrocZamknieta());
  ipcMain.handle('karta:kosz-spis', (_zd, ile) => (karty ? karty.spisKosza(ile) : []));
  ipcMain.handle('karta:kosz-przywroc', (_zd, url) => karty && karty.przywrocZKosza(url));
  ipcMain.handle('karta:duplikuj', (_zd, id) => karty && karty.duplikuj(Number(id)));
  ipcMain.handle('karta:przelacz', (_zd, id) => karty && karty.przelaczKarte(Number(id)));
  ipcMain.handle('karta:przenies', (_zd, id, indeks) => karty && karty.przenies(Number(id), Number(indeks)));
  ipcMain.handle('karta:przypnij', (_zd, id) => karty && karty.przypnij(Number(id)));
  ipcMain.handle('karta:wycisz', (_zd, id) => karty && karty.wycisz(Number(id)));
  ipcMain.handle('karta:uspij', (_zd, id) => karty && karty.uspij(Number(id)));
  ipcMain.handle('karta:grupa', (_zd, id, grupa) => karty && karty.przypiszGrupe(Number(id), grupa));
  ipcMain.handle('karta:nawiguj', (_zd, tekst) => karty && karty.nawiguj(String(tekst || '')));
  ipcMain.handle('karta:wstecz', () => karty && karty.wstecz());
  ipcMain.handle('karta:dalej', () => karty && karty.dalej());
  ipcMain.handle('karta:odswiez', () => karty && karty.odswiez());
  ipcMain.handle('karta:spis-nawigacji', () => (karty ? karty.historiaNawigacji() : { wstecz: [], dalej: [] }));
  ipcMain.handle('karta:idz-do-wpisu', (_zd, indeks) => Boolean(karty && karty.idzDoWpisuNawigacji(indeks)));
  ipcMain.handle('karta:zatrzymaj', () => karty && karty.zatrzymaj());
  ipcMain.handle('karta:powiekszenie', (_zd, kierunek) => karty && karty.powiekszenie(null, Number(kierunek)));
  ipcMain.handle('karta:podzial', (_zd, id) => {
    const wynik = karty && karty.przelaczPodzial(id != null ? Number(id) : null);
    wyslijUchwytPodzialu();
    return wynik;
  });
  ipcMain.handle('karta:podzial-uklad', (_zd, uklad) => {
    const wynik = karty && karty.ukladPodzialu(uklad);
    wyslijUchwytPodzialu();
    return wynik;
  });
  ipcMain.handle('karta:podzial-proporcja', (_zd, udzial) => {
    const wynik = karty && karty.proporcjaPodzialu(udzial);
    wyslijUchwytPodzialu();
    return wynik;
  });
  ipcMain.handle('karta:podzial-zamien', () => karty && karty.zamienPodzial());
  // Okno podreczne powloki (menu, paleta, wyszukiwarka kart, powiadomienie)
  // musi byc widoczne nad strona: widoki kart leza nad powloka, wiec na czas
  // otwarcia podnosimy powloke, a po zamknieciu karty wracaja na wierzch.
  ipcMain.handle('ui:nakladka', (_zd, czy) => {
    if (!okno || !widokUI || !karty) return false;
    if (czy) okno.contentView.addChildView(widokUI);
    else karty.podniesWidoki();
    return true;
  });
  ipcMain.handle('ui:znajdz-otwarty', (_zd, czy) => {
    znajdzOtwarty = Boolean(czy);
    rozmiesc();
    return znajdzOtwarty;
  });

  ipcMain.handle('karta:podzial-strona', (_zd, id) => (
    karty ? karty.ustawStroneDzielona(id) : false));
  ipcMain.handle('karta:otworz-plik', () => otworzPlikZDysku());
  ipcMain.handle('karta:otworz-sciezke', (_zd, sciezka) => otworzSciezkeWKarcie(sciezka));
  ipcMain.handle('karta:podzial-stan', () => (karty ? karty.stanPodzialu() : null));
  ipcMain.handle('karta:podzial-przeciagaj', (_zd, wlacz) => (
    wlacz ? zacznijPrzeciaganiePodzialu() : (zakonczPrzeciaganiePodzialu(), false)));
  ipcMain.handle('narzedzia:przelacz', (_zd, tryb) => karty && karty.przelaczNarzedzia(tryb));
  ipcMain.handle('narzedzia:stan', () => Boolean(karty && karty.czyNarzedzia()));
  ipcMain.handle('narzedzia:inspekcja', (_zd, x, y) => karty && karty.inspekcja(x, y));
  obsluzWewnetrzny('konsola:wykonaj', (_zd, kod) => (karty ? karty.wykonajSkrypt(kod) : null));
  ipcMain.handle('konsola:panel', (_zd, wymus) => przelaczKonsole(wymus));
  ipcMain.handle('konsola:panel-stan', () => konsolaOtwarta);
  // Widzety pulpitu: pogoda i skrzynka (strony lynx:// nie wychodza do sieci).
  ipcMain.handle('pulpit:pogoda', (_zd, miasto) => pulpit.pogoda(miasto, Date.now()));
  ipcMain.handle('pulpit:poczta', (_zd, adres) => pulpit.poczta(adres));
  ipcMain.handle('pulpit:kalendarz', (_zd, adres) => pulpit.kalendarz(adres));

  // Konta uzytkownika: wlasne dane i personalizacja.
  ipcMain.handle('konta:lista', () => konta.lista());
  ipcMain.handle('konta:aktywne', () => konta.aktywne());
  ipcMain.handle('konta:dodaj', (_zd, nazwa, barwa) => konta.dodaj(nazwa, barwa));
  ipcMain.handle('konta:zmien', (_zd, id, czesc) => {
    const wynik = konta.zmien(String(id || ''), czesc || {});
    if (wynik.ok) rozglos('ui:konto', konta.aktywne());
    return wynik;
  });
  ipcMain.handle('konta:usun', (_zd, id) => {
    const wynik = konta.usun(String(id || ''));
    if (wynik.ok) {
      wczytajDaneKonta();
      rozglos('ui:konto', konta.aktywne());
      rozglosZakladki();
    }
    return wynik;
  });
  ipcMain.handle('konta:przelacz', (_zd, id) => {
    const wynik = konta.przelacz(String(id || ''));
    if (!wynik.ok) return wynik;
    // Katalog danych sie zmienil: moduly czytaja od nowa, powloka odswieza
    // zakladki i personalizacje, a karty wracaja na strone startowa konta.
    wczytajDaneKonta();
    rozglos('ui:konto', konta.aktywne());
    rozglosZakladki();
    if (karty) karty.nowaKarta(ustawienia.pobierz('stronaStartowa') || 'lynx://start');
    return wynik;
  });
  ipcMain.handle('konta:barwy', () => konta.BARWY);

  // Uslugi Grupy Danaco: spis i dostepnosc (strony lynx:// nie moga same
  // wyjsc do sieci - CSP).
  ipcMain.handle('uslugi:spis', () => uslugi.spis());
  ipcMain.handle('uslugi:stan', () => uslugi.stan());

  // Witryny zainstalowane jako aplikacje (osobne okno bez paska kart).
  ipcMain.handle('aplikacje:lista', () => aplikacje.lista());
  ipcMain.handle('aplikacje:zainstaluj', (_zd, wpis) => {
    const info = karty && karty.aktywnaInfo();
    const dane = wpis && wpis.url ? wpis : (info ? { url: info.url, nazwa: info.tytul } : null);
    if (!dane) return { ok: false, blad: 'Brak aktywnej strony.' };
    return aplikacje.zainstaluj(dane);
  });
  ipcMain.handle('aplikacje:usun', (_zd, id) => aplikacje.usun(String(id || '')));
  ipcMain.handle('aplikacje:uruchom', (_zd, id) => aplikacje.uruchom(String(id || ''), {
    preload: path.join(__dirname, 'preload-karta.js'),
    podepnijMenuStrony: (wc) => menuStrony.podepnij(wc, {
      nowaKarta: (url, opcje) => karty && karty.nowaKarta(url, opcje || {}),
      doAI: (fraza, zrodlo, tryb) => zlecPanelowiAI(fraza, zrodlo, tryb),
      powiadom: (tekst) => doUI('ui:powiadomienie', { rodzaj: 'sukces', tekst }),
      konsola: () => przelaczKonsole(true),
    }),
  }));

  // Magazyn strony: ciasteczka z sesji oraz localStorage/sessionStorage karty.
  // Emulacja sieci: sprawdzenie strony bez lacza albo na wolnym laczu.
  // Idzie przez CDP (Network.emulateNetworkConditions), bo sesyjne
  // enableNetworkEmulation nie zatrzymuje zadan - sprawdzone na example.com.
  ipcMain.handle('siec:emulacja', async (_zd, tryb) => {
    const wybor = String(tryb || 'zwykla');
    const wc = karty && karty.aktywnaTresc();
    if (!wc) return { ok: false, tryb: 'zwykla', blad: 'Brak aktywnej karty.' };
    try {
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    } catch (blad) {
      // DevTools tej karty sa otwarte - one trzymaja debugger dla siebie.
      return { ok: false, tryb: 'zwykla', blad: 'Zamknij DevTools tej karty, aby emulować łącze.' };
    }
    const warunki = {
      offline: { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 },
      wolna: { offline: false, latency: 400, downloadThroughput: 50 * 1024, uploadThroughput: 25 * 1024 },
      zwykla: { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
    };
    try {
      await wc.debugger.sendCommand('Network.enable');
      await wc.debugger.sendCommand('Network.emulateNetworkConditions', warunki[wybor] || warunki.zwykla);
      if (wybor === 'zwykla') wc.debugger.detach();
      return { ok: true, tryb: wybor };
    } catch (blad) {
      return { ok: false, tryb: 'zwykla', blad: blad.message };
    }
  });

  ipcMain.handle('magazyn-strony:spis', async () => {
    const wc = karty && karty.aktywnaTresc();
    if (!wc) return { url: '', ciastka: [], lokalny: [], sesyjny: [] };
    const url = wc.getURL();
    let ciastka = [];
    if (/^https?:/i.test(url)) {
      try {
        ciastka = (await session.defaultSession.cookies.get({ url })).map((c) => ({
          nazwa: c.name, wartosc: c.value, domena: c.domain, sciezka: c.path,
          bezpieczne: Boolean(c.secure), tylkoHttp: Boolean(c.httpOnly),
          wygasa: c.expirationDate ? Math.round(c.expirationDate * 1000) : 0,
        }));
      } catch { ciastka = []; }
    }
    // Wartosci skracamy: panel ma pokazac, co lezy w magazynie, a nie
    // przeciagac przez IPC kilku megabajtow stanu aplikacji webowej.
    // Liczba wszystkich kluczy wraca osobno, zeby panel mogl napisac, ze lista
    // jest obcieta - inaczej 200 pozycji wyglada jak caly magazyn strony.
    const odczyt = `(() => { const zbierz = (m) => { try { const k = Object.keys(m);
        return { ile: k.length, wpisy: k.slice(0, 200)
          .map((n) => ({ nazwa: n, wartosc: String(m.getItem(n)).slice(0, 300) })) }; }
      catch (e) { return { ile: 0, wpisy: [] }; } };
      return { lokalny: zbierz(localStorage), sesyjny: zbierz(sessionStorage) }; })()`;
    let magazyny = { lokalny: { ile: 0, wpisy: [] }, sesyjny: { ile: 0, wpisy: [] } };
    try { magazyny = await wc.executeJavaScript(odczyt, true); } catch { /* strona bez magazynu */ }
    const l = magazyny.lokalny || { ile: 0, wpisy: [] };
    const se = magazyny.sesyjny || { ile: 0, wpisy: [] };
    return { url, ciastka, lokalny: l.wpisy || [], sesyjny: se.wpisy || [],
      lokalnyOgolem: l.ile || 0, sesyjnyOgolem: se.ile || 0, limitKluczy: 200 };
  });
  ipcMain.handle('magazyn-strony:usun', async (_zd, rodzaj, nazwa) => {
    const wc = karty && karty.aktywnaTresc();
    if (!wc) return false;
    const url = wc.getURL();
    if (rodzaj === 'ciastko') {
      try { await session.defaultSession.cookies.remove(url, String(nazwa)); return true; }
      catch { return false; }
    }
    const magazyn = rodzaj === 'sesyjny' ? 'sessionStorage' : 'localStorage';
    try {
      await wc.executeJavaScript(
        `(() => { try { ${magazyn}.removeItem(${JSON.stringify(String(nazwa))}); return true; }
          catch (e) { return false; } })()`, true);
      return true;
    } catch { return false; }
  });

  ipcMain.handle('siec:lista', () => {
    const wc = karty && karty.aktywnaTresc();
    return wc ? siec.lista(wc.id) : [];
  });
  ipcMain.handle('siec:podsumowanie', () => {
    const wc = karty && karty.aktywnaTresc();
    return wc ? siec.podsumowanie(wc.id) : { zadan: 0, rozmiar: 0, bledow: 0 };
  });
  ipcMain.handle('siec:wyczysc', () => {
    const wc = karty && karty.aktywnaTresc();
    if (wc) siec.wyczysc(wc.id);
    return true;
  });
  ipcMain.handle('konsola:lista', () => (karty ? karty.konsolaLista() : []));
  ipcMain.handle('konsola:wyczysc', () => karty && karty.konsolaWyczysc());
  ipcMain.handle('karta:znajdz', (_zd, fraza, opcje) => karty && karty.znajdz(fraza, opcje || {}));
  ipcMain.handle('karta:znajdz-koniec', () => karty && karty.zakonczZnajdowanie());
  ipcMain.handle('karta:kopiuj-adres', () => {
    const info = karty && karty.aktywnaInfo();
    if (!info) return false;
    clipboard.writeText(info.url);
    return true;
  });

  // Kopiowanie hasla: schowek czysci sie sam po CZAS_SCHOWKA_MS, o ile nikt
  // nie wstawil tam w miedzyczasie czegos innego. Bez tego haslo zostawaloby
  // w schowku do konca sesji systemowej.
  obsluzWewnetrzny('hasla:kopiuj', (_zd, id) => {
    const wynik = hasla.pobierzHaslo(String(id || ''));
    if (!wynik.ok) return { ok: false, blad: wynik.blad };
    clipboard.writeText(wynik.haslo);
    const zapisane = wynik.haslo;
    setTimeout(() => {
      if (clipboard.readText() === zapisane) clipboard.clear();
    }, CZAS_SCHOWKA_MS);
    return { ok: true, sekundy: Math.round(CZAS_SCHOWKA_MS / 1000) };
  });

  ipcMain.handle('schowek:zapisz', (_zd, tekst) => {
    const napis = String(tekst == null ? '' : tekst);
    if (!napis) return false;
    clipboard.writeText(napis);
    return true;
  });

  // Panel Danaco AI
  ipcMain.handle('panel:przelacz', (_zd, wymus) => przelaczPanel(wymus));
  ipcMain.handle('panel:stan', () => ({ otwarty: panelOtwarty }));

  // Rdzen Danaco AI (cztery tory kont)
  ipcMain.handle('ai:polecenie', (_zd, tekst, opcje) =>
    (ai ? ai.polecenie(tekst, opcje || {}) : 'brak-klienta'));
  ipcMain.handle('ai:stop', (_zd, tor) => (ai ? ai.stop(tor) : false));
  ipcMain.handle('ai:stan', (_zd, tor) => (ai ? ai.stan(tor) : false));
  ipcMain.handle('ai:historia', (_zd, tor) => (ai ? ai.historia(tor) : false));
  ipcMain.handle('ai:nowa-rozmowa', (_zd, tor) => (ai ? ai.nowaRozmowa(tor) : false));
  ipcMain.handle('ai:konta', () => (ai ? ai.odswiezKonta() : false));
  ipcMain.handle('ai:polacz', () => { if (ai) ai.polacz(); });
  ipcMain.handle('ai:stan-polaczenia', () =>
    (ai ? ai.stanBiezacy() : { stan: 'rozlaczony', adres: null, tory: [] }));

  // Kontekst strony dla narzedzi panelu (streszcz, tlumacz, wyjasnij).
  ipcMain.handle('ai:kontekst-strony', async (_zd, rodzaj) => {
    const wc = karty && karty.aktywnaTresc();
    if (!wc) return { ok: false, blad: 'Brak aktywnej karty.' };
    // PRYWATNOSC: tresc karty prywatnej nie opuszcza przegladarki. Rdzen AI
    // zapisuje polecenia na dysku serwera, wiec karta prywatna nie moze byc
    // zrodlem kontekstu (audyt 16.09.2026).
    if (karty.czyAktywnaPrywatna()) {
      return { ok: false, blad: 'Treść karty prywatnej nie jest wysyłana do Danaco AI.' };
    }
    if (rodzaj === 'zaznaczenie') {
      const tekst = await czytnik.zaznaczenie(wc);
      if (!tekst) return { ok: false, blad: 'Na stronie nie ma zaznaczonego tekstu.' };
      return { ok: true, url: wc.getURL(), tytul: wc.getTitle(), tekst };
    }
    const wynik = await czytnik.wyciagnij(wc);
    if (!wynik.ok) return wynik;
    return { ok: true, url: wynik.url, tytul: wynik.tytul, tekst: wynik.tekst,
      liczbaSlow: wynik.liczbaSlow };
  });

  // Ustawienia
  ipcMain.handle('ustawienia:pobierz', () => ustawienia.pobierzWszystkie());
  ipcMain.handle('ustawienia:zapisz', (_zd, czesc) => {
    const przed = ustawienia.pobierzWszystkie();
    const wynik = ustawienia.zapisz(czesc);
    zastosujMotyw();
    rozmiesc();
    rozglos('ui:ustawienia-zmiana', wynik);
    // Zmiana jezykow pisowni dziala od razu, bez restartu przegladarki.
    if (przed.pisowniaWlaczona !== wynik.pisowniaWlaczona
        || przed.pisowniaJezyki !== wynik.pisowniaJezyki) {
      ustawPisownie(sesjaKonta || session.defaultSession);
    }
    // Zmiana adresu albo tokenu rdzenia AI -> ponowne polaczenie WebSocket.
    const zmianaAi = ['aiUrl', 'aiUrlZapasowy', 'aiToken'].some((k) => przed[k] !== wynik[k]);
    if (ai && zmianaAi) ai.polacz();
    return wynik;
  });

  ipcMain.handle('ustawienia:domyslne', () => {
    const wynik = ustawienia.przywrocDomyslne();
    zastosujMotyw();
    rozmiesc();
    rozglos('ui:ustawienia-zmiana', wynik);
    return wynik;
  });

  // Certyfikaty
  ipcMain.handle('cert:dodaj-wyjatek', (zdarzenie, host, url) => {
    const wynik = certyfikaty.dodajWyjatek(String(host || ''));
    if (wynik && typeof url === 'string' && /^https:\/\//i.test(url)) {
      zdarzenie.sender.loadURL(url); // ponowna proba po dodaniu wyjatku
    }
    return wynik;
  });
  ipcMain.handle('cert:lista-wyjatkow', () => certyfikaty.listaWyjatkow());
  ipcMain.handle('cert:usun-wyjatek', (_zd, host) => certyfikaty.usunWyjatek(String(host || '')));

  // Historia przegladania
  ipcMain.handle('historia:lista', (_zd, opcje) => historia.lista(opcje || {}));
  // Zwraca usuniety wpis, zeby strona mogla zaproponowac cofniecie.
  ipcMain.handle('historia:usun', (_zd, id) => historia.usun(id));
  ipcMain.handle('historia:przywroc', (_zd, wpis) => historia.wstaw(wpis));
  ipcMain.handle('historia:wyczysc', (_zd, odKiedy) => historia.wyczysc(odKiedy));
  // Historia do pliku CSV - kancelaria rozlicza z niego czas pracy, a arkusz
  // otwiera plik bez kreatora importu (srednik + BOM).
  ipcMain.handle('historia:csv', async (_zd, opcje) => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const stempel = new Date().toISOString().slice(0, 10);
    const wybor = await dialog.showSaveDialog(okno, {
      title: 'Zapisz historie do pliku',
      defaultPath: path.join(app.getPath('documents'), 'historia-danaco-lynx-' + stempel + '.csv'),
      filters: [{ name: 'Arkusz CSV', extensions: ['csv'] }],
    });
    if (wybor.canceled || !wybor.filePath) return { ok: false, anulowano: true };
    try {
      require('node:fs').writeFileSync(wybor.filePath, historia.csv(opcje || {}), 'utf8');
      const ile = historia.lista(opcje || {}).length;
      return { ok: true, sciezka: wybor.filePath, wpisow: ile };
    } catch (blad) {
      return { ok: false, blad: blad.message };
    }
  });

  // Notatka do pliku .md - notatka ma dawac sie wyniesc z przegladarki,
  // a Markdown czyta sie i bez niej.
  // Katalog pobran wskazuje okno systemowe - strona ustawien dostaje gotowa
  // sciezke, wiec literowka nie ma jak trafic do konfiguracji.
  ipcMain.handle('ustawienia:wskaz-katalog', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const wybor = await dialog.showOpenDialog(okno, {
      title: 'Katalog pobranych plików',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (wybor.canceled || !wybor.filePaths.length) return { ok: false, anulowano: true };
    return { ok: true, katalog: wybor.filePaths[0] };
  });

  ipcMain.handle('notatki:do-pliku', async (_zd, id) => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const dokument = notatki.doMarkdown(String(id || ''));
    if (!dokument) return { ok: false, blad: 'Nie ma takiej notatki.' };
    const wybor = await dialog.showSaveDialog(okno, {
      title: 'Zapisz notatkę jako plik',
      defaultPath: path.join(app.getPath('documents'), notatki.nazwaPliku(dokument.notatka.tytul)),
      filters: [{ name: 'Dokument Markdown', extensions: ['md'] }],
    });
    if (wybor.canceled || !wybor.filePath) return { ok: false, anulowano: true };
    try {
      require('node:fs').writeFileSync(wybor.filePath, dokument.tekst, 'utf8');
      return { ok: true, sciezka: wybor.filePath };
    } catch (blad) {
      return { ok: false, blad: blad.message };
    }
  });

  // Zakladki
  ipcMain.handle('zakladki:lista', () => zakladki.lista());
  ipcMain.handle('zakladki:czy', (_zd, url) => zakladki.czyZakladka(String(url || '')));
  ipcMain.handle('zakladki:dodaj', (_zd, url, tytul) => {
    const w = zakladki.dodaj(String(url || ''), String(tytul || ''));
    if (w) rozglosZakladki();
    return w;
  });
  ipcMain.handle('zakladki:usun', (_zd, id) => {
    const w = zakladki.usun(id);
    if (w) rozglosZakladki();
    return w;
  });
  ipcMain.handle('zakladki:przelacz', (_zd, url, tytul) => {
    const jest = zakladki.przelacz(String(url || ''), String(tytul || ''));
    rozglosZakladki();
    return jest;
  });
  ipcMain.handle('zakladki:przelacz-aktywna', () => { przelaczZakladkeAktywnej(); });
  ipcMain.handle('zakladki:przesun', (_zd, id, krok) => {
    const ok = zakladki.przesun(Number(id), Number(krok));
    if (ok) rozglosZakladki();
    return ok;
  });
  // Favikona dla paska zakladek - z tej samej pamieci podrecznej, co karty.
  ipcMain.handle('zakladki:favikona', (_zd, url) => favikony.pobierzDlaStrony(String(url || '')));
  ipcMain.handle('zakladki:foldery', () => zakladki.foldery());
  ipcMain.handle('zakladki:zmien', (_zd, id, czesc) => {
    const wynik = zakladki.zmien(id, czesc || {});
    if (wynik) rozglosZakladki();
    return wynik;
  });
  ipcMain.handle('zakladki:zmien-folder', (_zd, stara, nowa) => {
    const ile = zakladki.zmienFolder(stara, nowa);
    if (ile) rozglosZakladki();
    return ile;
  });
  ipcMain.handle('zakladki:zmien-tytul', (_zd, id, tytul) => {
    const w = zakladki.zmienTytul(id, tytul);
    if (w) rozglosZakladki();
    return w;
  });

  // Pobierania
  ipcMain.handle('pobierania:lista', () => pobierania.lista());
  ipcMain.handle('pobierania:pauza', (_zd, id) => pobierania.pauza(id));
  ipcMain.handle('pobierania:wznow', (_zd, id) => pobierania.wznow(id));
  ipcMain.handle('pobierania:anuluj', (_zd, id) => pobierania.anuluj(id));
  ipcMain.handle('pobierania:otworz-folder', (_zd, id) => pobierania.otworzFolder(id));
  ipcMain.handle('pobierania:otworz-plik', (_zd, id) => pobierania.otworzPlik(id));
  ipcMain.handle('pobierania:usun', (_zd, id) => pobierania.usun(id));
  ipcMain.handle('pobierania:wyczysc', () => pobierania.wyczysc());

  // Rozszerzenia Chrome
  obsluzWewnetrzny('rozsz:lista', () => rozszerzenia.lista());
  obsluzWewnetrzny('rozsz:stan-warstwy', () => rozszerzenia.stanWarstwy());
  obsluzWewnetrzny('rozsz:wlacz', (_zd, sciezka) => rozszerzenia.wlacz(String(sciezka || '')));
  obsluzWewnetrzny('rozsz:wylacz', (_zd, sciezka) => rozszerzenia.wylacz(String(sciezka || '')));
  // Otwarcie strony rozszerzenia: okna akcji albo strony opcji. Bez tego
  // rozszerzenia dawalo sie tylko wlaczyc, nie dawalo sie ich uzyc.
  obsluzWewnetrzny('rozsz:otworz', async (_zd, sciezka, rodzaj) => {
    const adres = rozszerzenia.adresStrony(String(sciezka || ''),
      rodzaj === 'opcje' ? 'opcje' : 'akcja');
    if (!adres) {
      return { ok: false, blad: rodzaj === 'opcje'
        ? 'To rozszerzenie nie ma strony opcji.'
        : 'To rozszerzenie nie ma okna akcji.' };
    }
    if (karty) karty.nowaKarta(adres);
    return { ok: true, adres };
  });
  obsluzWewnetrzny('rozsz:usun', (_zd, sciezka) => rozszerzenia.usun(String(sciezka || '')));
  // Instalacja z archiwum: .zip albo .crx pobrany ze sklepu.
  obsluzWewnetrzny('rozsz:zainstaluj-z-pliku', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const wybor = await dialog.showOpenDialog(okno, {
      title: 'Wybierz archiwum rozszerzenia (.zip albo .crx)',
      properties: ['openFile'],
      filters: [{ name: 'Rozszerzenie', extensions: ['zip', 'crx'] }],
    });
    if (wybor.canceled || !wybor.filePaths || !wybor.filePaths[0]) {
      return { ok: false, anulowano: true };
    }
    return rozszerzenia.zainstalujZPliku(wybor.filePaths[0]);
  });
  obsluzWewnetrzny('rozsz:zaladuj-rozpakowane', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const wybor = await dialog.showOpenDialog(okno, {
      title: 'Wybierz rozpakowany katalog rozszerzenia (z manifest.json)',
      properties: ['openDirectory'],
    });
    if (wybor.canceled || !wybor.filePaths || !wybor.filePaths[0]) {
      return { ok: false, anulowano: true };
    }
    return rozszerzenia.zaladujRozpakowane(wybor.filePaths[0]);
  });

  // Menedzer hasel
  obsluzWewnetrzny('hasla:stan', () => hasla.stanSzyfrowania());
  obsluzWewnetrzny('hasla:lista', () => hasla.lista());
  obsluzWewnetrzny('hasla:pobierz', (_zd, id) => hasla.pobierzHaslo(String(id || '')));
  obsluzWewnetrzny('hasla:generuj', (_zd, dlugosc, opcje) => hasla.generujHaslo(dlugosc, opcje || {}));
  obsluzWewnetrzny('hasla:usun', (_zd, id) => hasla.usun(String(id || '')));
  obsluzWewnetrzny('hasla:zapisz', (_zd, wpis) => hasla.zapisz(wpis || {}));

  // Agent formularzy (preload-karta.js na stronach WWW)
  // BEZPIECZENSTWO: domena JEST WYPROWADZANA Z RZECZYWISTEGO URL nadawcy,
  // nie z danych przekazanych przez strone (ochrona przed podszywaniem).
  ipcMain.handle('hasla:dla-biezacej', (zdarzenie) => {
    const url = zdarzenie.sender.getURL();
    return { domena: hasla.normalizujDomene(url), wpisy: hasla.dlaDomeny(url) };
  });
  ipcMain.handle('hasla:wypelnij', (zdarzenie, id) => {
    const url = zdarzenie.sender.getURL();
    const wynik = hasla.danaLogowania(url, id ? String(id) : null);
    // BEZPIECZENSTWO: przy niezgodnosci domen NIE oddajemy hasla. Dotad
    // wynik niosl haslo razem z flaga ostrzezenia, a decyzje o pokazaniu
    // podejmowala strona (audyt 16.09.2026).
    if (wynik.ok && !hasla.tozsameDomeny(wynik.domena, url)) {
      return {
        ok: false,
        ostrzezenieDomeny: true,
        domena: wynik.domena,
        blad: 'Zapisane dane dotyczą innej domeny (' + wynik.domena + ') — nie wypełniono.',
      };
    }
    return wynik;
  });
  // Strona wysyla dane logowania po wyslaniu formularza; NIC nie jest zapisywane
  // do czasu zgody. Pytanie pokazuje powloka, bo baner w stronie ginal razem
  // z nawigacja po zalogowaniu. Adres bierzemy z rzeczywistego URL nadawcy.
  ipcMain.handle('hasla:zaproponuj-zapis', (zdarzenie, dane) => {
    const opis = hasla.odlozPropozycje({
      url: zdarzenie.sender.getURL(),
      login: (dane && dane.login) || '',
      haslo: (dane && dane.haslo) || '',
    });
    if (opis) doUI('ui:propozycja-hasla', opis);
    return { ok: Boolean(opis) };
  });
  ipcMain.handle('hasla:propozycja-zapisz', () => hasla.zapiszPropozycje());
  ipcMain.handle('hasla:propozycja-odrzuc', () => hasla.odrzucPropozycje());

  // Grupy kart
  ipcMain.handle('grupy:lista', () => grupy.lista());
  // Zmiana rejestru grup idzie z powrotem do powloki: pasek kart rysuje barwy
  // i zwiniete grupy z tego rejestru, wiec bez tego siedzial na starym stanie.
  ipcMain.handle('grupy:dodaj', (_zd, nazwa, barwa) => {
    const g = grupy.dodaj(nazwa, barwa);
    doUI('ui:grupy-zmiana', grupy.lista());
    return g;
  });
  ipcMain.handle('grupy:zmien', (_zd, id, czesc) => {
    const g = grupy.zmien(String(id || ''), czesc || {});
    doUI('ui:grupy-zmiana', grupy.lista());
    return g;
  });
  ipcMain.handle('grupy:usun', (_zd, id) => {
    const klucz = String(id || '');
    const ok = grupy.usun(klucz);
    // Karty nie moga wskazywac grupy, ktorej juz nie ma.
    if (ok && karty) karty.zdejmijGrupe(klucz);
    doUI('ui:grupy-zmiana', grupy.lista());
    return ok;
  });

  // Przestrzenie robocze
  ipcMain.handle('przestrzenie:lista', () => przestrzenie.lista());
  ipcMain.handle('przestrzenie:poprzednia-sesja', () => przestrzenie.poprzedniaSesja());
  ipcMain.handle('przestrzenie:przywroc-poprzednia', () => {
    const p = przestrzenie.poprzedniaSesja();
    if (!karty || !p || !Array.isArray(p.karty) || !p.karty.length) return { ok: false };
    return { ok: true, otwarte: karty.odtworzSesje(p.karty) };
  });
  ipcMain.handle('przestrzenie:zapisz', (_zd, nazwa, opcje) =>
    przestrzenie.zapisz(nazwa, karty ? karty.zrzucSesje() : [], opcje || {}));
  ipcMain.handle('przestrzenie:otworz', (_zd, id, opcje) => {
    const p = przestrzenie.pobierz(String(id || ''));
    if (!p || !karty) return 0;
    // 'przelacz' zamyka dotychczasowe karty (poza przypietymi): przestrzen
    // robocza ma byc zmiana kontekstu, a nie dosypaniem kart do stosu
    // (audyt 16.09.2026). Domyslnie zostaje dawne zachowanie - dokladanie.
    const ile = karty.odtworzSesje(p.karty);
    if (opcje && opcje.przelacz) karty.zamknijPozaOdtworzonymi();
    return ile;
  });
  ipcMain.handle('przestrzenie:usun', (_zd, id) => przestrzenie.usun(String(id || '')));

  // Notatki i lista do przeczytania
  ipcMain.handle('notatki:lista', (_zd, fraza) => notatki.lista(fraza));
  ipcMain.handle('notatki:dodaj', (_zd, wpis) => notatki.dodaj(wpis || {}));
  ipcMain.handle('notatki:zmien', (_zd, id, czesc) => notatki.zmien(String(id || ''), czesc || {}));
  ipcMain.handle('notatki:usun', (_zd, id) => notatki.usun(String(id || '')));
  ipcMain.handle('czytanie:lista', () => notatki.listaCzytania());
  ipcMain.handle('czytanie:dodaj', (_zd, url, tytul) => notatki.dodajDoCzytania(url, tytul));
  ipcMain.handle('czytanie:oznacz', (_zd, id) => notatki.oznaczPrzeczytana(String(id || '')));
  ipcMain.handle('czytanie:usun', (_zd, id) => notatki.usunZCzytania(String(id || '')));

  // Zrzuty i wydruk
  ipcMain.handle('zrzuty:wykonaj', (_zd, opcje) =>
    zrzuty.zrzut(karty && karty.aktywnaTresc(), opcje || {}));
  ipcMain.handle('zrzuty:pdf', () => zrzuty.doPdf(karty && karty.aktywnaTresc()));
  ipcMain.handle('strona:zapisz', (_zd, sciezka) => zapiszStroneNaDysk(sciezka || ''));
  ipcMain.handle('zrzuty:lista', () => zrzuty.lista());
  ipcMain.handle('zrzuty:otworz-folder', (_zd, id) => zrzuty.otworzFolder(String(id || '')));
  ipcMain.handle('zrzuty:otworz-plik', (_zd, id) => zrzuty.otworzPlik(id));
  ipcMain.handle('zrzuty:usun', (_zd, id) => zrzuty.usun(String(id || '')));

  // Tarcza prywatnosci
  ipcMain.handle('tarcza:podsumowanie', () => {
    const info = karty && karty.aktywnaInfo();
    return blokada.podsumowanie(info ? info.url : '');
  });
  ipcMain.handle('tarcza:przelacz-witryne', () => {
    const info = karty && karty.aktywnaInfo();
    const wynik = blokada.przelaczWitryne(info ? info.url : '');
    if (karty) karty.odswiez();
    return wynik;
  });
  ipcMain.handle('tarcza:przelacz-globalnie', () => blokada.przelaczGlobalnie());
  ipcMain.handle('tarcza:stan', () => blokada.stan());
  // Hosty zasobow http wczytanych przez aktywna karte po https - panel klodki
  // nazywa je po imieniu, zeby ostrzezenie dalo sie sprawdzic.
  ipcMain.handle('strona:mieszana-tresc', () => {
    const wc = karty && karty.aktywnaTresc();
    return wc ? mieszanaTresc.hosty(wc.id) : { aktywne: [], bierne: [] };
  });
  ipcMain.handle('tarcza:dodaj-domene', (_zd, domena) => blokada.dodajDomene(domena));
  ipcMain.handle('tarcza:usun-domene', (_zd, domena) => blokada.usunDomene(domena));
  // Subskrypcja listy domen: lista wbudowana starzeje sie razem z wydaniem.
  ipcMain.handle('tarcza:aktualizuj-liste', (_zd, url) =>
    blokada.aktualizujZeZrodla(String(url || ''), Date.now()));
  ipcMain.handle('tarcza:usun-zrodlo', () => blokada.usunZrodlo());

  // Uprawnienia stron
  ipcMain.handle('uprawnienia:lista', () => uprawnienia.lista());
  ipcMain.handle('uprawnienia:rozstrzygnij', (_zd, klucz, zgoda, zapamietaj) =>
    uprawnienia.rozstrzygnij(String(klucz || ''), Boolean(zgoda), zapamietaj !== false));
  ipcMain.handle('uprawnienia:ustaw', (_zd, origin, upr, decyzja) =>
    uprawnienia.ustaw(String(origin || ''), String(upr || ''), String(decyzja || '')));
  ipcMain.handle('uprawnienia:usun', (_zd, klucz) => uprawnienia.usun(String(klucz || '')));

  // Czytnik
  ipcMain.handle('czytnik:wyciagnij', () => czytnik.wyciagnij(karty && karty.aktywnaTresc()));
  ipcMain.handle('czytnik:ostatni', () => czytnik.ostatniWyciag());

  // Dane witryny
  ipcMain.handle('dane-witryn:spis', () => daneWitryn.spis());
  // Powiekszenia per witryna leza w osobnym magazynie kart, ale dla Operatora
  // to ta sama rzecz co dane witryn - stad wspolna strona.
  ipcMain.handle('powiekszenia:spis', () => MenedzerKart.spisPowiekszen());
  ipcMain.handle('powiekszenia:zapomnij', (_zd, host) => (
    karty ? karty.zapomnijPowiekszenie(host) : false));
  ipcMain.handle('zadania:spis', () => zadania.spis(karty && karty.karty));
  ipcMain.handle('dane-witryn:wyczysc', (_zd, domena) => daneWitryn.wyczysc(domena));
  ipcMain.handle('witryna:wyczysc-dane', async (_zd, url) => {
    const adres = String(url || (karty && karty.aktywnaInfo() && karty.aktywnaInfo().url) || '');
    let origin = null;
    try { origin = new URL(adres).origin; } catch { return { ok: false, blad: 'Nieprawidlowy adres.' }; }
    try {
      await session.defaultSession.clearStorageData({ origin });
      uprawnienia.usunDlaOrigin(origin);
      return { ok: true, origin };
    } catch (blad) {
      return { ok: false, blad: blad.message };
    }
  });
  // Wymiana zakladek z Chrome/Firefox/Edge (format Netscape).
  ipcMain.handle('zakladki:importuj-plik', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const wybor = await dialog.showOpenDialog(okno, {
      title: 'Wskaz plik zakladek innej przegladarki',
      properties: ['openFile'],
      filters: [{ name: 'Zakladki HTML', extensions: ['html', 'htm'] }],
    });
    if (wybor.canceled || !wybor.filePaths || !wybor.filePaths[0]) {
      return { ok: false, anulowano: true };
    }
    const wynik = zakladkiPliki.importuj(wybor.filePaths[0]);
    if (wynik.ok) rozglosZakladki();
    return wynik;
  });
  ipcMain.handle('zakladki:eksportuj-plik', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const stempel = new Date().toISOString().slice(0, 10);
    const wybor = await dialog.showSaveDialog(okno, {
      title: 'Zapisz zakladki',
      defaultPath: path.join(app.getPath('documents'), 'zakladki-danaco-lynx-' + stempel + '.html'),
      filters: [{ name: 'Zakladki HTML', extensions: ['html'] }],
    });
    if (wybor.canceled || !wybor.filePath) return { ok: false, anulowano: true };
    return zakladkiPliki.eksportuj(wybor.filePath);
  });

  // Przeniesienie pracy na inny komputer. Plik NIE zawiera hasel ani tokenow.
  obsluzWewnetrzny('dane:eksportuj', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const stempel = new Date().toISOString().slice(0, 10);
    const wybor = await dialog.showSaveDialog(okno, {
      title: 'Zapisz dane przegladania',
      defaultPath: path.join(app.getPath('documents'), 'danaco-lynx-' + stempel + '.json'),
      filters: [{ name: 'Dane Danaco Lynx', extensions: ['json'] }],
    });
    if (wybor.canceled || !wybor.filePath) return { ok: false, anulowano: true };
    return dane.eksportuj(wybor.filePath);
  });
  obsluzWewnetrzny('dane:importuj', async () => {
    if (!okno) return { ok: false, blad: 'Brak okna aplikacji.' };
    const wybor = await dialog.showOpenDialog(okno, {
      title: 'Wskaz plik danych Danaco Lynx',
      properties: ['openFile'],
      filters: [{ name: 'Dane Danaco Lynx', extensions: ['json'] }],
    });
    if (wybor.canceled || !wybor.filePaths || !wybor.filePaths[0]) {
      return { ok: false, anulowano: true };
    }
    const wynik = dane.importuj(wybor.filePaths[0]);
    if (wynik.ok) {
      rozglosZakladki();
      rozglos('ui:ustawienia-zmiana', ustawienia.pobierzWszystkie());
    }
    return wynik;
  });

  obsluzWewnetrzny('witryna:wyczysc-wszystko', async () => {
    try {
      await session.defaultSession.clearStorageData();
      await session.defaultSession.clearCache();
      favikony.wyczysc();
      return { ok: true };
    } catch (blad) {
      return { ok: false, blad: blad.message };
    }
  });

  // Podpowiedzi omniboksu
  // Zrodla: zakladki, historia, otwarte karty, strony wewnetrzne.
  ipcMain.handle('omnibox:podpowiedzi', (_zd, fraza) => {
    const surowa = String(fraza || '').trim();
    if (!surowa) return [];
    const szukane = bezDiakrytyki(surowa);
    const wynik = [];
    // Ten sam adres potrafi wystapic w zakladkach i wielokrotnie w historii -
    // w podpowiedziach pokazuje sie raz, przy pierwszym napotkanym zrodle.
    const juzJest = new Set();
    const dodaj = (rodzaj, tekst, adres) => {
      if (wynik.length >= 12 || juzJest.has(adres)) return;
      juzJest.add(adres);
      wynik.push({ rodzaj, tekst, adres });
    };
    for (const nazwa of Object.keys(protokol.STRONY)) {
      if (bezDiakrytyki(nazwa).includes(szukane)) dodaj('strona', 'lynx://' + nazwa, 'lynx://' + nazwa);
    }
    // Otwarte karty: przejscie do karty zamiast otwierania jej drugi raz.
    // Adres `karta:<id>` powloka rozpoznaje i przelacza fokus.
    if (karty && typeof karty.spisKart === 'function') {
      for (const k of karty.spisKart()) {
        if (k.aktywna) continue;
        if (bezDiakrytyki((k.tytul || '') + ' ' + (k.url || '')).includes(szukane)) {
          dodaj('karta', k.tytul || k.url, 'karta:' + k.id);
        }
      }
    }
    for (const z of zakladki.lista()) {
      if (bezDiakrytyki(z.tytul + ' ' + z.url).includes(szukane)) dodaj('zakladka', z.tytul, z.url);
    }
    // Notatki i lista do przeczytania: wlasne zapiski tez maja byc pod reka
    // z paska adresu, a nie tylko na swoich stronach.
    for (const n of notatki.lista('')) {
      if (wynik.length >= 10) break;
      if (!bezDiakrytyki((n.tytul || '') + ' ' + (n.tresc || '')).includes(szukane)) continue;
      const adres = /^https?:/i.test(String(n.url || '')) ? n.url : 'lynx://notatki';
      dodaj('notatka', n.tytul || 'Notatka', adres);
    }
    for (const c of notatki.listaCzytania()) {
      if (wynik.length >= 10) break;
      if (bezDiakrytyki((c.tytul || '') + ' ' + c.url).includes(szukane)) {
        dodaj('czytanie', c.tytul || c.url, c.url);
      }
    }
    // Historia filtruje po surowej frazie; dokladamy dopasowanie bez ogonkow,
    // zeby "zakladki" znalazlo tez "Zakładki".
    for (const h of historia.lista({ limit: 400 })) {
      if (wynik.length >= 11) break;
      if (bezDiakrytyki((h.tytul || '') + ' ' + h.url).includes(szukane)) {
        dodaj('historia', h.tytul || h.url, h.url);
      }
    }
    // Skrot wyszukiwarki ("lex ...") ma pierwszenstwo przed domyslna.
    const skrot = ustawienia.rozpoznajSkrot(surowa);
    if (skrot) {
      wynik.unshift({
        rodzaj: 'szukaj',
        tekst: skrot.nazwa + ': ' + skrot.fraza,
        adres: skrot.adres + encodeURIComponent(skrot.fraza),
      });
    }
    const baza = ustawienia.pobierz('wyszukiwarka');
    dodaj('szukaj', 'Szukaj: ' + fraza, baza + encodeURIComponent(fraza));
    return wynik.slice(0, 12);
  });

  // Wersje skladnikow dla strony lynx://informacje - czytane z procesu,
  // zeby strona nie powielala liczb, ktore i tak sie rozjada.
  ipcMain.handle('system:wersje', () => ({
    aplikacja: app.getVersion(),
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    platforma: process.platform + ' ' + process.arch,
    profil: app.getPath('userData'),
    rdzenAi: ustawienia.pobierz('aiUrl'),
  }));

  // Otwieranie adresu w domyslnej aplikacji systemowej
  ipcMain.handle('system:otworz-zewnetrznie', (_zd, url) => {
    if (!/^https?:\/\//i.test(String(url || ''))) return false;
    shell.openExternal(String(url));
    return true;
  });
}

// Cykl zycia aplikacji.
app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  ustawienia.inicjuj(userData);
  zastosujMotyw();
  konta.inicjuj(userData);

  certyfikaty.inicjuj(userData);
  certyfikaty.zarejestrujObsluge(app);
  blokada.inicjuj(userData);
  uprawnienia.inicjuj(userData, (zapytanie) => doUI('ui:uprawnienie', zapytanie));
  // Dane zalezne od konta czytaja z katalogu konta aktywnego.
  wczytajDaneKonta();

  pobierania.inicjuj(userData, (lista) => rozglos('pobierania:zmiana', lista));
  pobierania.podepnijSesje(session.defaultSession);
  siec.podepnijSesje(session.defaultSession);
  blokada.podepnijSesje(session.defaultSession);
  mieszanaTresc.podepnijSesje(session.defaultSession);
  uprawnienia.podepnijSesje(session.defaultSession);
  protokol.zarejestrujObsluge(path.join(__dirname, 'ui', 'strony'));

  // Sesja kart prywatnych: wylacznie w pamieci, wlasny magazyn ciasteczek.
  sesjaPrywatna = session.fromPartition('lynx-prywatna');
  blokada.podepnijSesje(sesjaPrywatna);
  mieszanaTresc.podepnijSesje(sesjaPrywatna);
  uprawnienia.podepnijSesje(sesjaPrywatna);
  // Pobranie z karty prywatnej tez ma byc widoczne w menedzerze - dotad nie
  // mialo zadnej obslugi (audyt 16.09.2026) - ale nie idzie do historii.
  pobierania.podepnijSesje(sesjaPrywatna, { prywatna: true });
  siec.podepnijSesje(sesjaPrywatna);

  // Rozszerzenia Chrome: inicjalizacja trwalosci stanu + ladowanie startowe.
  // W aplikacji spakowanej (asar) katalog rozszerzenia/ jest wynoszony jako
  // extraResources -> <resources>/rozszerzenia (loadExtension nie czyta z asar).
  const katalogWbudowanychRozszerzen = (() => {
    const fs = require('node:fs');
    const kandydaci = [path.join(__dirname, 'rozszerzenia')];
    if (process.resourcesPath) kandydaci.push(path.join(process.resourcesPath, 'rozszerzenia'));
    for (const k of kandydaci) {
      try { if (fs.statSync(k).isDirectory()) return k; } catch { /* nastepny */ }
    }
    return kandydaci[0];
  })();
  rozszerzenia.inicjuj(userData, katalogWbudowanychRozszerzen);
  await rozszerzenia.zaladujStartowe();

  zarejestrujIpc();
  zbudujMenu();
  utworzOkno();

  // Klient rdzenia Danaco AI (danaco-lynx-ai, cztery tory kont).
  ai = new KlientAI(() => ustawienia.pobierzWszystkie(), wyslijAiDoUI);
  ai.polacz();

  // Usypianie kart bezczynnych - oszczednosc pamieci przy wielu kartach.
  timerUspiania = setInterval(() => {
    if (karty && ustawienia.pobierz('uspianieKart') !== false) karty.uspijBezczynne();
  }, ODSTEP_USPIANIA_MS);

  // Migawka sesji w tle: po awarii albo zabiciu procesu zdarzenie `close`
  // nie przychodzi, a bez tego zapisu wszystkie karty przepadaly.
  timerSesji = setInterval(zapiszSesjeJesliSieZmienila, ODSTEP_ZAPISU_SESJI_MS);

  app.on('activate', () => { if (!okno) utworzOkno(); });
});

app.on('before-quit', async () => {
  if (typeof historia.utrwalTeraz === 'function') historia.utrwalTeraz();
  if (typeof blokada.utrwalTeraz === 'function') blokada.utrwalTeraz();
  if (timerUspiania) { clearInterval(timerUspiania); timerUspiania = null; }
  if (timerSesji) { clearInterval(timerSesji); timerSesji = null; }
  if (ustawienia.pobierz('czyscPrzyZamknieciu') === true) {
    try { await session.defaultSession.clearStorageData(); }
    catch (blad) { dz.ostrzezenie('czyszczenie danych przy wyjsciu:', blad.message); }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// BEZPIECZENSTWO: blokada otwierania nowych okien z tresci stron;
// window.open trafia do nowej karty.
app.on('web-contents-created', (_zd, tresc) => {
  tresc.setWindowOpenHandler(({ url }) => {
    if (karty && /^https?:\/\//i.test(url)) karty.nowaKarta(url);
    return { action: 'deny' };
  });
});
