// =============================================================================
// Danaco Lynx - proces glowny (main process)
// Powloka przegladarki na silniku Chromium poprzez Electron.
// Architektura: BaseWindow + WebContentsView (pasek/panel UI + widoki kart).
// =============================================================================
'use strict';

const path = require('node:path');
const {
  app,
  BaseWindow,
  WebContentsView,
  dialog,
  ipcMain,
  Menu,
  session,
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
const { MenedzerKart } = require('./karty');
const { KlientRdzenia } = require('./eadmin-rdzen');

// --- Stale ukladu okna -------------------------------------------------------
const WYSOKOSC_PASKA = 88;    // pasek kart + pasek adresu (px)
const WYSOKOSC_ZAKLADEK = 32; // pasek zakladek (px, gdy wlaczony)
const SZEROKOSC_PANELU = 380; // panel E-Administratora (px)

/** Laczna wysokosc paska gornego z uwzglednieniem paska zakladek. */
function wysokoscPaska() {
  return WYSOKOSC_PASKA + (ustawienia.pobierz('paskaZakladek') === false ? 0 : WYSOKOSC_ZAKLADEK);
}

/** @type {BaseWindow|null} */ let okno = null;
/** @type {WebContentsView|null} */ let widokUI = null;
/** @type {MenedzerKart|null} */ let karty = null;
/** @type {KlientRdzenia|null} */ let rdzen = null;
let panelOtwarty = false;

/** Przekazuje zdarzenie strumienia rdzenia do powloki UI (kanal 'eadmin:zdarzenie'). */
function wyslijEadminDoUI(zdarzenie) {
  if (widokUI && !widokUI.webContents.isDestroyed()) {
    widokUI.webContents.send('eadmin:zdarzenie', zdarzenie);
  }
}

// Schemat lynx:// musi byc zarejestrowany jako uprzywilejowany PRZED app.ready.
protokol.zarejestrujSchemat();

// -----------------------------------------------------------------------------
// Uklad: rozmieszczenie widoku UI oraz widoku aktywnej karty w oknie.
// -----------------------------------------------------------------------------
function rozmiesc() {
  if (!okno) return;
  const [szer, wys] = okno.getContentSize();

  // Widok UI (pasek + panel) pokrywa cale okno; widok karty lezy NAD nim,
  // wyciety tak, by pasek u gory i panel z prawej pozostaly widoczne.
  widokUI.setBounds({ x: 0, y: 0, width: szer, height: wys });

  const szerPanelu = panelOtwarty ? SZEROKOSC_PANELU : 0;
  const yGorny = wysokoscPaska();
  karty.ustawObszar({
    x: 0,
    y: yGorny,
    width: Math.max(0, szer - szerPanelu),
    height: Math.max(0, wys - yGorny),
  });
}

function przelaczPanel() {
  panelOtwarty = !panelOtwarty;
  rozmiesc();
  if (widokUI) widokUI.webContents.send('ui:panel', { otwarty: panelOtwarty });
}

// -----------------------------------------------------------------------------
// Rozglaszanie zdarzenia do wszystkich zywych rendererow (powloka UI + karty).
// Sluzy odswiezaniu paska zakladek i strony lynx://pobierania w czasie
// rzeczywistym. Renderery bez zarejestrowanego nasluchu (zwykle strony WWW)
// po prostu ignoruja komunikat - preload-karta.js nie udostepnia im API.
// -----------------------------------------------------------------------------
function rozglos(kanal, dane) {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send(kanal, dane);
  }
}

/** Rozgłasza aktualny stan zakladek (pasek w powloce + strona lynx://zakladki). */
function rozglosZakladki() { rozglos('zakladki:zmiana', zakladki.lista()); }

/** Przelacza zakladke dla aktywnej karty (skrot Ctrl+D / gwiazdka). */
function przelaczZakladkeAktywnej() {
  if (!karty) return;
  const info = karty.aktywnaInfo();
  if (!info) return;
  zakladki.przelacz(info.url, info.tytul);
  rozglosZakladki();
  karty.wyslijStan(); // odswiez gwiazdke w pasku adresu
}

// -----------------------------------------------------------------------------
// Tworzenie glownego okna przegladarki.
// -----------------------------------------------------------------------------
function utworzOkno() {
  okno = new BaseWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    title: 'Danaco Lynx',
    backgroundColor: '#10141f',
  });

  // Widok powloki UI (pasek kart, omnibox, panel E-Administratora).
  widokUI = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,   // BEZPIECZENSTWO: izolacja kontekstu
      nodeIntegration: false,   // BEZPIECZENSTWO: brak Node w rendererze
      sandbox: true,
    },
  });
  okno.contentView.addChildView(widokUI);
  widokUI.webContents.loadFile(path.join(__dirname, 'ui', 'index.html'));

  // Menedzer kart - widoki WebContentsView dodawane NAD widokiem UI.
  karty = new MenedzerKart(okno, widokUI, {
    preloadKarty: path.join(__dirname, 'preload-karta.js'),
  });

  // Widok UI laduje sie asynchronicznie - po zaladowaniu dosylamy biezacy stan kart.
  widokUI.webContents.once('did-finish-load', () => { if (karty) karty.wyslijStan(); });

  okno.on('resize', rozmiesc);
  okno.on('closed', () => { okno = null; widokUI = null; karty = null; });

  rozmiesc();
  karty.nowaKarta('lynx://start');
}

// -----------------------------------------------------------------------------
// Menu aplikacji (dostarcza m.in. skrot Ctrl+E dla panelu E-Administratora).
// -----------------------------------------------------------------------------
function zbudujMenu() {
  const szablon = [
    {
      label: 'Plik',
      submenu: [
        {
          label: 'Nowa karta',
          accelerator: 'CmdOrCtrl+T',
          click: () => karty && karty.nowaKarta('lynx://start'),
        },
        {
          label: 'Zamknij karte',
          accelerator: 'CmdOrCtrl+W',
          click: () => karty && karty.zamknijAktywna(),
        },
        {
          label: 'Dodaj/usun zakladke',
          accelerator: 'CmdOrCtrl+D',
          click: () => przelaczZakladkeAktywnej(),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Zakoncz' },
      ],
    },
    {
      label: 'Zakladki i historia',
      submenu: [
        {
          label: 'Zakladki',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => karty && karty.nowaKarta('lynx://zakladki'),
        },
        {
          label: 'Historia przegladania',
          accelerator: 'CmdOrCtrl+H',
          click: () => karty && karty.nowaKarta('lynx://historia'),
        },
        {
          label: 'Pobierania',
          accelerator: 'CmdOrCtrl+J',
          click: () => karty && karty.nowaKarta('lynx://pobierania'),
        },
        {
          label: 'Menedzer hasel',
          click: () => karty && karty.nowaKarta('lynx://hasla'),
        },
        {
          label: 'Rozszerzenia',
          click: () => karty && karty.nowaKarta('lynx://rozszerzenia'),
        },
        { type: 'separator' },
        {
          label: 'Ustawienia',
          accelerator: 'CmdOrCtrl+,',
          click: () => karty && karty.nowaKarta('lynx://ustawienia'),
        },
        {
          label: 'Wyjatki certyfikatow',
          click: () => karty && karty.nowaKarta('lynx://certyfikaty'),
        },
      ],
    },
    {
      label: 'Widok',
      submenu: [
        {
          label: 'Panel E-Administratora',
          accelerator: 'CmdOrCtrl+E',
          click: () => przelaczPanel(),
        },
        { type: 'separator' },
        {
          label: 'Odswiez strone',
          accelerator: 'CmdOrCtrl+R',
          click: () => karty && karty.odswiez(),
        },
        { role: 'toggleDevTools', label: 'Narzedzia deweloperskie (UI)' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(szablon));
}

// -----------------------------------------------------------------------------
// Kanaly IPC (renderer UI -> proces glowny).
// -----------------------------------------------------------------------------
function zarejestrujIpc() {
  ipcMain.handle('karta:nowa', (_zd, url) => karty && karty.nowaKarta(typeof url === 'string' ? url : 'lynx://start'));
  ipcMain.handle('karta:zamknij', (_zd, id) => karty && karty.zamknijKarte(Number(id)));
  ipcMain.handle('karta:przelacz', (_zd, id) => karty && karty.przelaczKarte(Number(id)));
  ipcMain.handle('karta:nawiguj', (_zd, tekst) => karty && karty.nawiguj(String(tekst || '')));
  ipcMain.handle('karta:wstecz', () => karty && karty.wstecz());
  ipcMain.handle('karta:dalej', () => karty && karty.dalej());
  ipcMain.handle('karta:odswiez', () => karty && karty.odswiez());

  ipcMain.handle('panel:przelacz', () => przelaczPanel());
  ipcMain.handle('panel:stan', () => ({ otwarty: panelOtwarty }));

  ipcMain.handle('ustawienia:pobierz', () => ustawienia.pobierzWszystkie());
  ipcMain.handle('ustawienia:zapisz', (_zd, czesc) => {
    const przed = ustawienia.pobierzWszystkie();
    const wynik = ustawienia.zapisz(czesc);
    // Zmiana ustawien wplywajaca na uklad (pasek zakladek) i wyglad powloki.
    rozmiesc();
    rozglos('ui:ustawienia-zmiana', wynik);
    // Zmiana adresu/tokenu rdzenia -> ponowne polaczenie WebSocket.
    const zmianaRdzenia = ['rdzenUrl', 'rdzenUrlZapasowy', 'rdzenToken']
      .some((k) => przed[k] !== wynik[k]);
    if (rdzen && zmianaRdzenia) rdzen.polacz();
    return wynik;
  });

  // --- Rdzen e-Administratora (danaco-eadmin-core, WebSocket) --------------------
  ipcMain.handle('eadmin:polecenie', (_zd, tekst, katalog) =>
    rdzen ? rdzen.polecenie(tekst, katalog) : false);
  ipcMain.handle('eadmin:stop', () => (rdzen ? rdzen.stop() : false));
  ipcMain.handle('eadmin:stan', () => (rdzen ? rdzen.stan() : false));
  ipcMain.handle('eadmin:historia', () => (rdzen ? rdzen.historia() : false));
  ipcMain.handle('eadmin:pamiec', (_zd, akcja, nazwa) =>
    rdzen ? rdzen.pamiec(akcja, nazwa) : false);
  ipcMain.handle('eadmin:polacz', () => { if (rdzen) rdzen.polacz(); });
  ipcMain.handle('eadmin:stan-polaczenia', () =>
    (rdzen ? rdzen.stanBiezacy() : { stan: 'rozlaczony', adres: null, powitanie: null }));

  // Wywolywane ze strony ostrzezenia lynx://ostrzezenie-cert (preload-karta.js).
  ipcMain.handle('cert:dodaj-wyjatek', (zdarzenie, host, url) => {
    const wynik = certyfikaty.dodajWyjatek(String(host || ''));
    if (wynik && typeof url === 'string' && /^https:\/\//i.test(url)) {
      zdarzenie.sender.loadURL(url); // ponowna proba po dodaniu wyjatku
    }
    return wynik;
  });
  ipcMain.handle('cert:lista-wyjatkow', () => certyfikaty.listaWyjatkow());
  ipcMain.handle('cert:usun-wyjatek', (_zd, host) => certyfikaty.usunWyjatek(String(host || '')));

  // --- Historia przegladania ----------------------------------------------------
  ipcMain.handle('historia:lista', (_zd, opcje) => historia.lista(opcje || {}));
  ipcMain.handle('historia:usun', (_zd, id) => historia.usun(id));
  ipcMain.handle('historia:wyczysc', () => historia.wyczysc());

  // --- Zakladki -----------------------------------------------------------------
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
  // Przelacza zakladke dla podanego adresu.
  ipcMain.handle('zakladki:przelacz', (_zd, url, tytul) => {
    const jest = zakladki.przelacz(String(url || ''), String(tytul || ''));
    rozglosZakladki();
    return jest;
  });
  // Przelacza zakladke dla aktywnej karty (gwiazdka / Ctrl+D).
  ipcMain.handle('zakladki:przelacz-aktywna', () => { przelaczZakladkeAktywnej(); });

  // --- Pobierania ---------------------------------------------------------------
  ipcMain.handle('pobierania:lista', () => pobierania.lista());
  ipcMain.handle('pobierania:pauza', (_zd, id) => pobierania.pauza(id));
  ipcMain.handle('pobierania:wznow', (_zd, id) => pobierania.wznow(id));
  ipcMain.handle('pobierania:anuluj', (_zd, id) => pobierania.anuluj(id));
  ipcMain.handle('pobierania:otworz-folder', (_zd, id) => pobierania.otworzFolder(id));
  ipcMain.handle('pobierania:usun', (_zd, id) => pobierania.usun(id));
  ipcMain.handle('pobierania:wyczysc', () => pobierania.wyczysc());

  // --- Rozszerzenia Chrome (menedzer lynx://rozszerzenia) -----------------------
  ipcMain.handle('rozsz:lista', () => rozszerzenia.lista());
  ipcMain.handle('rozsz:stan-warstwy', () => rozszerzenia.stanWarstwy());
  ipcMain.handle('rozsz:wlacz', (_zd, sciezka) => rozszerzenia.wlacz(String(sciezka || '')));
  ipcMain.handle('rozsz:wylacz', (_zd, sciezka) => rozszerzenia.wylacz(String(sciezka || '')));
  ipcMain.handle('rozsz:usun', (_zd, sciezka) => rozszerzenia.usun(String(sciezka || '')));
  // Wybor katalogu wymaga dialogu systemowego (GUI).
  ipcMain.handle('rozsz:zaladuj-rozpakowane', async () => {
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

  // --- Menedzer hasel (lynx://hasla + agent formularzy) -------------------------
  ipcMain.handle('hasla:stan', () => hasla.stanSzyfrowania());
  ipcMain.handle('hasla:lista', () => hasla.lista());
  ipcMain.handle('hasla:pobierz', (_zd, id) => hasla.pobierzHaslo(String(id || '')));
  ipcMain.handle('hasla:generuj', (_zd, dlugosc, opcje) => hasla.generujHaslo(dlugosc, opcje || {}));
  ipcMain.handle('hasla:usun', (_zd, id) => hasla.usun(String(id || '')));
  // Zapis ze strony menedzera: domena podana jawnie (zaufana strona lynx://).
  ipcMain.handle('hasla:zapisz', (_zd, wpis) => hasla.zapisz(wpis || {}));

  // --- Agent formularzy (preload-karta.js na stronach WWW) ----------------------
  // BEZPIECZENSTWO: domena JEST WYPROWADZANA Z RZECZYWISTEGO URL nadawcy,
  // nie z danych przekazanych przez strone (ochrona przed podszywaniem/phishingiem).
  ipcMain.handle('hasla:dla-biezacej', (zdarzenie) => {
    const url = zdarzenie.sender.getURL();
    return { domena: hasla.normalizujDomene(url), wpisy: hasla.dlaDomeny(url) };
  });
  // Autouzupelnienie: zwraca login+haslo dla domeny nadawcy (po wyborze wpisu).
  ipcMain.handle('hasla:wypelnij', (zdarzenie, id) => {
    const url = zdarzenie.sender.getURL();
    const wynik = hasla.danaLogowania(url, id ? String(id) : null);
    // Ostrzezenie o niezgodnosci domeny (gdyby wpis pochodzil z innej domeny).
    if (wynik.ok && !hasla.tozsameDomeny(wynik.domena, url)) {
      wynik.ostrzezenieDomeny = true;
    }
    return wynik;
  });
  // Propozycja zapisu po wyslaniu formularza logowania (login+haslo z agenta).
  ipcMain.handle('hasla:zaproponuj-zapis', (zdarzenie, dane) => {
    const url = zdarzenie.sender.getURL();
    const domenaBiezaca = hasla.normalizujDomene(url);
    return hasla.zapisz({
      domena: domenaBiezaca,
      url,
      login: (dane && dane.login) || '',
      haslo: (dane && dane.haslo) || '',
    });
  });
}

// -----------------------------------------------------------------------------
// Cykl zycia aplikacji.
// -----------------------------------------------------------------------------
app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  ustawienia.inicjuj(userData);
  certyfikaty.inicjuj(userData);
  certyfikaty.zarejestrujObsluge(app);
  historia.inicjuj(userData);
  zakladki.inicjuj(userData);
  pobierania.inicjuj(userData, (lista) => rozglos('pobierania:zmiana', lista));
  pobierania.podepnijSesje(session.defaultSession);
  protokol.zarejestrujObsluge(path.join(__dirname, 'ui', 'strony'));

  // Menedzer hasel (safeStorage - klucz systemowy).
  hasla.inicjuj(userData);

  // Rozszerzenia Chrome: inicjalizacja trwalosci stanu + ladowanie startowe
  // (wbudowane app/rozszerzenia/ + dograne userData/rozszerzenia/).
  // W aplikacji spakowanej (asar) katalog rozszerzenia/ jest wynoszony jako
  // extraResources -> <resources>/rozszerzenia (loadExtension nie czyta z asar);
  // stad wybor pierwszego istniejacego katalogu z fallbackiem na resourcesPath.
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

  // Klient WebSocket rdzenia e-Administratora (danaco-eadmin-core, model M1).
  rdzen = new KlientRdzenia(() => ustawienia.pobierzWszystkie(), wyslijEadminDoUI);
  rdzen.polacz();

  app.on('activate', () => { if (!okno) utworzOkno(); });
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
