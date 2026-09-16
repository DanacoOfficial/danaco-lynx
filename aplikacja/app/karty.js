// =============================================================================
// Danaco Lynx - menedzer kart (proces glowny)
// Kazda karta = osobny WebContentsView dodany nad widokiem UI.
// =============================================================================
'use strict';

const { WebContentsView } = require('electron');
const ustawienia = require('./ustawienia');
const certyfikaty = require('./certyfikaty');
const historia = require('./historia');
const zakladki = require('./zakladki');

let licznikId = 0;

class MenedzerKart {
  /**
   * @param {import('electron').BaseWindow} okno
   * @param {import('electron').WebContentsView} widokUI widok powloki (odbiera zdarzenia stanu)
   * @param {{preloadKarty: string}} opcje
   */
  constructor(okno, widokUI, opcje) {
    this.okno = okno;
    this.widokUI = widokUI;
    this.opcje = opcje;
    /** @type {Map<number, {id:number, widok:WebContentsView, tytul:string, url:string, laduje:boolean}>} */
    this.karty = new Map();
    this.aktywnaId = null;
    this.obszar = { x: 0, y: 88, width: 800, height: 600 };
  }

  // --- Uklad ------------------------------------------------------------------
  ustawObszar(obszar) {
    this.obszar = obszar;
    const karta = this.karty.get(this.aktywnaId);
    if (karta) karta.widok.setBounds(this.obszar);
  }

  // --- Operacje na kartach ------------------------------------------------------
  nowaKarta(url) {
    const id = ++licznikId;
    const widok = new WebContentsView({
      webPreferences: {
        preload: this.opcje.preloadKarty,
        contextIsolation: true, // BEZPIECZENSTWO
        nodeIntegration: false, // BEZPIECZENSTWO
        sandbox: true,
      },
    });
    const karta = { id, widok, tytul: 'Nowa karta', url: url || '', laduje: false };
    this.karty.set(id, karta);
    this._podepnijZdarzenia(karta);

    this.okno.contentView.addChildView(widok);
    widok.setBounds(this.obszar);
    widok.webContents.loadURL(url || 'lynx://start');
    this.przelaczKarte(id);
    return id;
  }

  zamknijKarte(id) {
    const karta = this.karty.get(id);
    if (!karta) return;
    this.okno.contentView.removeChildView(karta.widok);
    karta.widok.webContents.close();
    this.karty.delete(id);

    if (this.aktywnaId === id) {
      const pozostale = [...this.karty.keys()];
      if (pozostale.length > 0) this.przelaczKarte(pozostale[pozostale.length - 1]);
      else this.nowaKarta('lynx://start'); // przegladarka zawsze ma >= 1 karte
    }
    this._wyslijStan();
  }

  zamknijAktywna() { if (this.aktywnaId != null) this.zamknijKarte(this.aktywnaId); }

  przelaczKarte(id) {
    const karta = this.karty.get(id);
    if (!karta) return;
    this.aktywnaId = id;
    for (const k of this.karty.values()) k.widok.setVisible(k.id === id);
    karta.widok.setBounds(this.obszar);
    // Widok aktywnej karty na wierzch (ponowne dodanie przenosi na koniec listy).
    this.okno.contentView.addChildView(karta.widok);
    this._wyslijStan();
  }

  // --- Nawigacja ---------------------------------------------------------------
  /**
   * Omnibox: tekst moze byc adresem URL albo fraza do wyszukiwarki.
   */
  nawiguj(tekst) {
    const karta = this.karty.get(this.aktywnaId);
    if (!karta) return;
    karta.widok.webContents.loadURL(this._zinterpretuj(tekst.trim()));
  }

  _zinterpretuj(tekst) {
    if (!tekst) return 'lynx://start';
    // BEZPIECZENSTWO: schemat lynx:// tylko z bialej listy stron wewnetrznych.
    if (/^lynx:\/\//i.test(tekst)) {
      return /^lynx:\/\/[a-z0-9-]+\/?$/i.test(tekst) ? tekst.toLowerCase() : 'lynx://start';
    }
    if (/^https?:\/\/\S+$/i.test(tekst)) return tekst;
    if (/^file:|^javascript:|^data:/i.test(tekst)) return 'lynx://start'; // zablokowane schematy
    // Wyglada jak domena (kropka, brak spacji) -> https://
    if (!/\s/.test(tekst) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(tekst)) {
      return 'https://' + tekst;
    }
    if (/^localhost(:\d+)?(\/\S*)?$/i.test(tekst)) return 'http://' + tekst;
    // Fraza -> wyszukiwarka z ustawien.
    const baza = ustawienia.pobierz('wyszukiwarka');
    return baza + encodeURIComponent(tekst);
  }

  wstecz() { const k = this._aktywna(); if (k && k.widok.webContents.navigationHistory.canGoBack()) k.widok.webContents.navigationHistory.goBack(); }
  dalej() { const k = this._aktywna(); if (k && k.widok.webContents.navigationHistory.canGoForward()) k.widok.webContents.navigationHistory.goForward(); }
  odswiez() { const k = this._aktywna(); if (k) k.widok.webContents.reload(); }

  _aktywna() { return this.karty.get(this.aktywnaId); }

  /** Publiczne ponowne wyslanie stanu (np. gdy widok UI skonczy sie ladowac). */
  wyslijStan() { this._wyslijStan(); }

  // --- Zdarzenia stanu -----------------------------------------------------------
  _podepnijZdarzenia(karta) {
    const wc = karta.widok.webContents;
    wc.on('page-title-updated', (_zd, tytul) => {
      karta.tytul = tytul;
      this._zapiszHistorie(karta.url, tytul); // uzupelnij tytul biezacego wpisu
      this._wyslijStan();
    });
    wc.on('did-start-loading', () => { karta.laduje = true; this._wyslijStan(); });
    wc.on('did-stop-loading', () => { karta.laduje = false; this._wyslijStan(); });
    wc.on('did-navigate', (_zd, url) => {
      karta.url = url;
      this._zapiszHistorie(url, karta.tytul);
      this._wyslijStan();
    });
    wc.on('did-navigate-in-page', (_zd, url) => { karta.url = url; this._wyslijStan(); });
  }

  /** Zapisuje odwiedziny do historii, o ile nie wylaczono tego w ustawieniach. */
  _zapiszHistorie(url, tytul) {
    if (ustawienia.pobierz('historiaWlaczona') === false) return;
    historia.dodaj(url, tytul);
  }

  /** Informacje o aktywnej karcie (dla przelaczania zakladki, gwiazdki). */
  aktywnaInfo() {
    const k = this._aktywna();
    return k ? { url: k.url, tytul: k.tytul } : null;
  }

  /**
   * Wskaznik klodki: stan bezpieczenstwa wyprowadzany ze schematu URL
   * oraz z rejestru wyjatkow certyfikatow (moduly certyfikaty.js).
   */
  _stanBezpieczenstwa(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'lynx:') return 'lokalna';
      if (u.protocol === 'https:') {
        return certyfikaty.czyWyjatek(u.hostname) ? 'ostrzezenie' : 'bezpieczna';
      }
      return 'niebezpieczna';
    } catch {
      return 'nieznana';
    }
  }

  _wyslijStan() {
    if (!this.widokUI || this.widokUI.webContents.isDestroyed()) return;
    const lista = [...this.karty.values()].map((k) => ({
      id: k.id,
      tytul: k.tytul || k.url || 'Nowa karta',
      url: k.url,
      laduje: k.laduje,
      aktywna: k.id === this.aktywnaId,
      bezpieczenstwo: this._stanBezpieczenstwa(k.url),
      zakladka: zakladki.czyZakladka(k.url), // stan gwiazdki w pasku adresu
      mozeWstecz: k.widok.webContents.navigationHistory.canGoBack(),
      mozeDalej: k.widok.webContents.navigationHistory.canGoForward(),
    }));
    this.widokUI.webContents.send('ui:karty', lista);
  }
}

module.exports = { MenedzerKart };
