// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - menedzer kart (proces glowny).
// Kazda karta = osobny WebContentsView dodany nad widokiem UI.
'use strict';

const { WebContentsView } = require('electron');
const ustawienia = require('./ustawienia');
const { Magazyn } = require('./magazyn');
const certyfikaty = require('./certyfikaty');
const historia = require('./historia');
const zakladki = require('./zakladki');
const favikony = require('./favikony');
const mieszanaTresc = require('./mieszana-tresc');

let licznikId = 0;

// Powiekszenie zapamietane per witryna, jak w kazdej przegladarce.
const magazynPowiekszen = new Magazyn('powiekszenia.json', { witryny: {} });

function _hostAdresu(url) {
  try { return new URL(url).host.toLowerCase(); } catch { return ''; }
}

/** Ile pozycji nawigacji pokazuje menu pod prawym przyciskiem strzalki. */
const PAMIEC_STRZALEK = 12;
/** Szerokosc szczeliny miedzy widokami podzialu - pole uchwytu myszy (px). */
const SZCZELINA = 6;
/** Ile zamknietych kart pamieta kosz (Ctrl+Shift+T). */
const POJEMNOSC_KOSZA = 25;
/** Ile wpisow konsoli pamieta jedna karta (panel inspekcji). */
const POJEMNOSC_KONSOLI = 400;
/** Po jakim czasie bezczynnosci karta moze zostac uspiona. */
/** Domyslny prog bezczynnosci; Operator zmienia go w ustawieniach. */
const CZAS_USPIENIA_MS = 30 * 60 * 1000;
/** Etykieta karty do czasu, az strona poda wlasny tytul. */
const TYTUL_ZASTEPCZY = 'Nowa karta';
/** Dozwolone poziomy powiekszenia (wspolczynniki Chromium). */
const POZIOMY_POWIEKSZENIA = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

class MenedzerKart {
  constructor(okno, widokUI, opcje) {
    this.okno = okno;
    this.widokUI = widokUI;
    this.opcje = opcje;
    /** @type {Map<number, object>} */
    this.karty = new Map();
    /** Kolejnosc kart w pasku (przypiete zawsze na poczatku). @type {number[]} */
    this.kolejnosc = [];
    this.aktywnaId = null;
    /** Druga karta widoku dzielonego (null = widok pojedynczy). */
    this.podzialId = null;
    /** Widok gospodarza DevTools (null = narzedzia zamkniete). */
    this.widokNarzedzi = null;
    this.trybNarzedzi = 'prawo';
    this.kartaNarzedzi = null;
    /** Uklad podzialu: 'pion' (obok siebie) albo 'poziom' (jeden nad drugim). */
    this.podzialUklad = 'pion';
    /** Udzial pierwszego widoku w podziale (0.2-0.8). */
    this.podzialProporcja = 0.5;
    /** Prostokat szczeliny miedzy widokami podzialu (albo null). */
    this.uchwytPodzialu = null;
    /** @type {Array<{url:string, tytul:string, czas:number}>} */
    this.kosz = [];
    this.obszar = { x: 0, y: 88, width: 800, height: 600 };
    /** Ostatnio szukana fraza - odroznia nowe szukanie od przejscia do kolejnego trafienia. */
    this._szukane = null;
    this._szukaneWielkosc = false;
  }

  // Uklad
  ustawObszar(obszar) {
    this.obszar = obszar;
    this._rozmiescWidoki();
  }

  /** Rozklada widok aktywnej karty (i drugiej karty w widoku dzielonym). */
  _rozmiescWidoki() {
    const aktywna = this.karty.get(this.aktywnaId);
    const druga = this.podzialId != null ? this.karty.get(this.podzialId) : null;
    if (!aktywna) return;

    // Panel narzedzi zabiera polowe obszaru (prawa albo dolna); reszta zostaje
    // dla karty i ewentualnego podzialu.
    let obszar = this.obszar;
    if (this.widokNarzedzi) {
      if (this.trybNarzedzi === 'dol') {
        const wysokosc = Math.floor(this.obszar.height / 2);
        obszar = { ...this.obszar, height: this.obszar.height - wysokosc };
        this.widokNarzedzi.setBounds({
          ...this.obszar, y: this.obszar.y + obszar.height, height: wysokosc,
        });
      } else {
        const szerokosc = Math.floor(this.obszar.width / 2);
        obszar = { ...this.obszar, width: this.obszar.width - szerokosc };
        this.widokNarzedzi.setBounds({
          ...this.obszar, x: this.obszar.x + obszar.width, width: szerokosc,
        });
      }
    }

    if (!druga) {
      aktywna.widok.setBounds(obszar);
      this.uchwytPodzialu = null;
      return;
    }
    // Miedzy widokami zostaje szczelina: widac przez nia powloke, ktora
    // rysuje w tym miejscu uchwyt do przeciagania proporcji myszka.
    const udzial = Math.min(0.8, Math.max(0.2, Number(this.podzialProporcja) || 0.5));
    if (this.podzialUklad === 'poziom') {
      const gora = Math.floor((obszar.height - SZCZELINA) * udzial);
      aktywna.widok.setBounds({ ...obszar, height: gora });
      druga.widok.setBounds({
        ...obszar,
        y: obszar.y + gora + SZCZELINA,
        height: obszar.height - gora - SZCZELINA,
      });
      this.uchwytPodzialu = {
        x: obszar.x, y: obszar.y + gora, width: obszar.width, height: SZCZELINA,
      };
      return;
    }
    const lewa = Math.floor((obszar.width - SZCZELINA) * udzial);
    aktywna.widok.setBounds({ ...obszar, width: lewa });
    druga.widok.setBounds({
      ...obszar,
      x: obszar.x + lewa + SZCZELINA,
      width: obszar.width - lewa - SZCZELINA,
    });
    this.uchwytPodzialu = {
      x: obszar.x + lewa, y: obszar.y, width: SZCZELINA, height: obszar.height,
    };
  }

  // Operacje na kartach
  nowaKarta(url, opcje) {
    const o = opcje || {};
    const id = ++licznikId;
    const webPreferences = {
      preload: this.opcje.preloadKarty,
      contextIsolation: true, // BEZPIECZENSTWO
      nodeIntegration: false, // BEZPIECZENSTWO
      sandbox: true,
      // Wbudowany czytnik PDF Chromium. W Electronie domyslnie wylaczony,
      // wiec pismo w PDF nie otwieralo sie w karcie, tylko szlo do pobran.
      // To nie sa wtyczki NPAPI/PPAPI - tych Chromium nie ma juz wcale.
      plugins: true,
    };
    // Karta prywatna dostaje osobna sesje w pamieci (bez trwalego profilu).
    if (o.prywatna && this.opcje.sesjaPrywatna) {
      webPreferences.session = this.opcje.sesjaPrywatna;
    } else if (typeof this.opcje.sesjaKonta === 'function') {
      // Konto inne niz glowne ma wlasna sesje: ciasteczka i magazyny osobno.
      const sesja = this.opcje.sesjaKonta();
      if (sesja) webPreferences.session = sesja;
    }

    const widok = new WebContentsView({ webPreferences });
    const karta = {
      id,
      widok,
      tytul: TYTUL_ZASTEPCZY,
      url: url || '',
      favikona: null,
      laduje: false,
      przypieta: Boolean(o.przypieta),
      wyciszona: false,
      uspiona: false,
      prywatna: Boolean(o.prywatna),
      grupa: o.grupa || null,
      powiekszenie: 1,
      ostatniaAktywnosc: Date.now(),
      urlUspiony: null,
      /** Bufor komunikatow konsoli strony (panel inspekcji). */
      konsola: [],
    };
    this.karty.set(id, karta);
    this._wstawWKolejnosc(id, karta.przypieta);
    this._podepnijZdarzenia(karta);
    if (typeof this.opcje.podepnijMenuStrony === 'function') {
      this.opcje.podepnijMenuStrony(widok.webContents);
    }

    this.okno.contentView.addChildView(widok);
    widok.setBounds(this.obszar);
    widok.webContents.loadURL(url || 'lynx://start');
    if (o.wTle) { widok.setVisible(false); this._wyslijStan(); }
    else this.przelaczKarte(id);
    return id;
  }

  /** Wstawia id do kolejnosci paska: przypiete przed zwyklymi. */
  _wstawWKolejnosc(id, przypieta) {
    if (!przypieta) { this.kolejnosc.push(id); return; }
    const pierwszaZwykla = this.kolejnosc.findIndex((x) => {
      const k = this.karty.get(x);
      return k && !k.przypieta;
    });
    if (pierwszaZwykla < 0) this.kolejnosc.push(id);
    else this.kolejnosc.splice(pierwszaZwykla, 0, id);
  }

  zamknijKarte(id) {
    const karta = this.karty.get(id);
    if (!karta) return;
    // Karta przypieta wymaga najpierw odpiecia - chroni przed przypadkiem.
    if (karta.przypieta) return;

    // Do kosza trafiaja tez strony wewnetrzne; karty prywatne nigdy.
    if (karta.url && !karta.prywatna && /^(https?|lynx):/i.test(karta.url)) {
      this.kosz.unshift({ url: karta.url, tytul: karta.tytul, czas: Date.now() });
      this.kosz = this.kosz.slice(0, POJEMNOSC_KOSZA);
    }
    if (this.podzialId === id) this.podzialId = null;
    // Bufory diagnostyczne trzymane per webContents zwalniamy PRZED zamknieciem
    // widoku - potem identyfikator jest juz nie do odczytania i wpisy zostawaly
    // w pamieci do konca pracy programu (audyt 16.09.2026).
    if (!karta.widok.webContents.isDestroyed()) {
      const idTresci = karta.widok.webContents.id;
      mieszanaTresc.wyczysc(idTresci);
      if (this.opcje && typeof this.opcje.zwolnijBufory === 'function') {
        this.opcje.zwolnijBufory(idTresci);
      }
    }
    karta.konsola = [];
    this.okno.contentView.removeChildView(karta.widok);
    karta.widok.webContents.close();
    this.karty.delete(id);
    this.kolejnosc = this.kolejnosc.filter((x) => x !== id);

    if (this.aktywnaId === id) {
      if (this.kolejnosc.length > 0) this.przelaczKarte(this.kolejnosc[this.kolejnosc.length - 1]);
      else this.nowaKarta('lynx://start'); // przegladarka zawsze ma >= 1 karte
    }
    this._wyslijStan();
  }

  zamknijAktywna() { if (this.aktywnaId != null) this.zamknijKarte(this.aktywnaId); }

  /** Zamyka wszystkie karty poza wskazana (przypiete zostaja). */
  zamknijPozostale(id) {
    for (const x of [...this.kolejnosc]) if (x !== id) this.zamknijKarte(x);
  }

  /**
   * Zamyka duplikaty: z kazdego adresu zostaje karta najstarsza w kolejnosci
   * paska. Karty przypiete i prywatne zostaja nietkniete - przypieta jest
   * miejscem pracy, a prywatna ma wlasna sesje, ktorej nie da sie odtworzyc.
   */
  zamknijDuplikaty() {
    const widziane = new Set();
    let zamkniete = 0;
    for (const id of [...this.kolejnosc]) {
      const k = this.karty.get(id);
      if (!k || k.przypieta || k.prywatna) continue;
      const klucz = String(k.url || '');
      if (!klucz) continue;
      if (widziane.has(klucz)) {
        this.zamknijKarte(id);
        zamkniete += 1;
      } else {
        widziane.add(klucz);
      }
    }
    return zamkniete;
  }

  /** Zamyka karty na prawo od wskazanej. */
  zamknijNaPrawo(id) {
    const i = this.kolejnosc.indexOf(id);
    if (i < 0) return;
    for (const x of this.kolejnosc.slice(i + 1)) this.zamknijKarte(x);
  }

  /**
   * Zamyka karty stojace przed wskazana. Karty przypietych i tak nie ruszy
   * zamknijKarte, wiec poczatek paska zostaje nietkniety.
   */
  zamknijNaLewo(id) {
    const i = this.kolejnosc.indexOf(id);
    if (i <= 0) return 0;
    let zamkniete = 0;
    for (const x of this.kolejnosc.slice(0, i)) {
      const k = this.karty.get(x);
      if (!k || k.przypieta) continue;
      this.zamknijKarte(x);
      zamkniete += 1;
    }
    return zamkniete;
  }

  /**
   * Podnosi widoki kart nad widok powloki. Widoki kart leza nad powloka,
   * wiec kazde okno podreczne powloki (menu, paleta, wyszukiwarka kart)
   * musi na czas otwarcia wejsc na wierzch - a potem karty wracaja na swoje.
   */
  podniesWidoki() {
    for (const id of this.kolejnosc) {
      const k = this.karty.get(id);
      if (!k || (id !== this.aktywnaId && id !== this.podzialId)) continue;
      this.okno.contentView.addChildView(k.widok);
    }
  }

  /** Przywraca ostatnio zamknieta karte (Ctrl+Shift+T). */
  przywrocZamknieta() {
    const wpis = this.kosz.shift();
    if (!wpis) return null;
    return this.nowaKarta(wpis.url);
  }

  /**
   * Spis kosza dla strony startowej i palety: adres, tytul i czas zamkniecia.
   * Sam kosz zostaje nietkniety - to tylko podglad.
   */
  spisKosza(ile) {
    const limit = Math.min(POJEMNOSC_KOSZA, Math.max(1, Number(ile) || 8));
    return this.kosz.slice(0, limit).map((w) => ({
      url: String(w.url || ''),
      tytul: String(w.tytul || w.url || '').slice(0, 160),
      czas: w.czas || 0,
    }));
  }

  /** Przywraca wskazana karte z kosza (klikniecie w kafel na pulpicie). */
  przywrocZKosza(url) {
    const adres = String(url || '');
    const i = this.kosz.findIndex((w) => w.url === adres);
    if (i < 0) return null;
    const [wpis] = this.kosz.splice(i, 1);
    return this.nowaKarta(wpis.url);
  }

  /** Otwiera kopie wskazanej karty. */
  duplikuj(id) {
    const karta = this.karty.get(id);
    if (!karta) return null;
    return this.nowaKarta(karta.url, { grupa: karta.grupa, prywatna: karta.prywatna });
  }

  przelaczKarte(id) {
    const karta = this.karty.get(id);
    if (!karta) return;
    this.aktywnaId = id;
    karta.ostatniaAktywnosc = Date.now();
    if (karta.uspiona) this.obudz(id);

    for (const k of this.karty.values()) {
      k.widok.setVisible(k.id === id || k.id === this.podzialId);
    }
    // Widoku nie dodajemy ponownie, zeby go podniesc: kolejnosc dzieci ustala
    // sie przy tworzeniu karty, a ponowne dodanie zrywa znajdowanie na stronie.
    this._rozmiescWidoki();
    this._wyslijStan();
  }

  /** Przelacza na karte o wskazanym indeksie paska (Ctrl+1..8). */
  przelaczIndeks(indeks) {
    const id = indeks === 9 ? this.kolejnosc[this.kolejnosc.length - 1] : this.kolejnosc[indeks - 1];
    if (id != null) this.przelaczKarte(id);
  }

  /** Przechodzi do nastepnej/poprzedniej karty (Ctrl+Tab). */
  przesunFokus(krok) {
    if (this.kolejnosc.length === 0) return;
    const i = this.kolejnosc.indexOf(this.aktywnaId);
    const nowy = ((i + krok) % this.kolejnosc.length + this.kolejnosc.length) % this.kolejnosc.length;
    this.przelaczKarte(this.kolejnosc[nowy]);
  }

  /** Zmienia miejsce karty w pasku (przeciaganie). */
  przenies(id, docelowyIndeks) {
    const i = this.kolejnosc.indexOf(id);
    if (i < 0) return;
    this.kolejnosc.splice(i, 1);
    const j = Math.max(0, Math.min(this.kolejnosc.length, Number(docelowyIndeks) || 0));
    this.kolejnosc.splice(j, 0, id);
    this._wyslijStan();
  }

  // Wlasciwosci karty
  przypnij(id) {
    const k = this.karty.get(id);
    if (!k) return;
    k.przypieta = !k.przypieta;
    this.kolejnosc = this.kolejnosc.filter((x) => x !== id);
    this._wstawWKolejnosc(id, k.przypieta);
    this._wyslijStan();
  }

  wycisz(id) {
    const k = this.karty.get(id);
    if (!k) return;
    k.wyciszona = !k.wyciszona;
    k.widok.webContents.setAudioMuted(k.wyciszona);
    this._wyslijStan();
  }

  /** Usypia karte: zwalnia pamiec renderera, zapamietujac adres powrotu. */
  uspij(id) {
    const k = this.karty.get(id);
    if (!k || k.uspiona || k.przypieta || k.id === this.aktywnaId) return;
    // Druga karta podzialu jest widoczna caly czas, wiec usypianiu nie podlega.
    if (k.id === this.podzialId) return;
    if (!/^https?:/i.test(k.url)) return;
    // Tytul zapamietany osobno: inaczej uspione karty nazwalyby sie "Start".
    k.urlUspiony = k.url;
    k.tytulUspiony = k.tytul;
    k.uspiona = true;
    k.widok.webContents.loadURL('lynx://start');
    this._wyslijStan();
  }

  obudz(id) {
    const k = this.karty.get(id);
    if (!k || !k.uspiona) return;
    k.uspiona = false;
    if (k.urlUspiony) k.widok.webContents.loadURL(k.urlUspiony);
    k.urlUspiony = null;
    k.tytulUspiony = null;
    this._wyslijStan();
  }

  /** Prog bezczynnosci z ustawien (minuty), z domyslna wartoscia w zapasie. */
  _progUspienia() {
    const minuty = Number(ustawienia.pobierz('uspianieMinuty'));
    if (!Number.isFinite(minuty) || minuty < 5 || minuty > 240) return CZAS_USPIENIA_MS;
    return minuty * 60 * 1000;
  }

  /** Usypia karty bezczynne dluzej niz prog z ustawien (zegar z main.js). */
  uspijBezczynne() {
    const teraz = Date.now();
    for (const k of this.karty.values()) {
      if (teraz - k.ostatniaAktywnosc > this._progUspienia()) this.uspij(k.id);
    }
  }

  /**
   * Zdejmuje wskazana grupe ze wszystkich kart - wolane po usunieciu grupy
   * z rejestru. Bez tego karta wskazywala grupe, ktorej nie ma, a powloka
   * doczytywala rejestr w nieskonczonosc (awaria 17.09.2026).
   */
  zdejmijGrupe(grupa) {
    let ile = 0;
    for (const k of this.karty.values()) {
      if (k.grupa !== grupa) continue;
      k.grupa = null;
      ile += 1;
    }
    if (ile) this._wyslijStan();
    return ile;
  }

  przypiszGrupe(id, grupa) {
    const k = this.karty.get(id);
    if (!k) return;
    k.grupa = grupa || null;
    this._wyslijStan();
  }

  // Powiekszenie
  /** Inicjalizuje magazyn powiekszen (wolane raz z main.js). */
  static inicjujPowiekszenia(katalogUserData) {
    magazynPowiekszen.inicjuj(katalogUserData);
  }

  /** Spis witryn z zapamietanym powiekszeniem: [{host, powiekszenie}]. */
  static spisPowiekszen() {
    return Object.entries(magazynPowiekszen.dane.witryny)
      .map(([host, powiekszenie]) => ({ host, powiekszenie }))
      .sort((a, b) => a.host.localeCompare(b.host));
  }

  /**
   * Zdejmuje zapamietane powiekszenie witryny (albo wszystkich, gdy host
   * pusty). Otwarte karty tej witryny wracaja do 100% od razu - inaczej
   * zdjecie wpisu w spisie nie bylo widac az do ponownego wejscia.
   */
  zapomnijPowiekszenie(host) {
    const klucz = String(host || '');
    if (klucz) delete magazynPowiekszen.dane.witryny[klucz];
    else magazynPowiekszen.dane.witryny = {};
    magazynPowiekszen.utrwal();
    for (const k of this.karty.values()) {
      if (klucz && _hostAdresu(k.url) !== klucz) continue;
      if (k.powiekszenie === 1 || k.uspiona) continue;
      k.powiekszenie = 1;
      k.widok.webContents.setZoomFactor(1);
    }
    this._wyslijStan();
    return true;
  }

  powiekszenie(id, kierunek) {
    const k = this.karty.get(id != null ? id : this.aktywnaId);
    if (!k) return 1;
    if (kierunek === 0) k.powiekszenie = 1;
    else {
      const i = POZIOMY_POWIEKSZENIA.indexOf(k.powiekszenie);
      const bazowy = i < 0 ? POZIOMY_POWIEKSZENIA.indexOf(1) : i;
      const nowy = Math.max(0, Math.min(POZIOMY_POWIEKSZENIA.length - 1, bazowy + Math.sign(kierunek)));
      k.powiekszenie = POZIOMY_POWIEKSZENIA[nowy];
    }
    k.widok.webContents.setZoomFactor(k.powiekszenie);
    const host = _hostAdresu(k.url);
    if (host) {
      if (k.powiekszenie === 1) delete magazynPowiekszen.dane.witryny[host];
      else magazynPowiekszen.dane.witryny[host] = k.powiekszenie;
      magazynPowiekszen.utrwal();
    }
    this._wyslijStan();
    return k.powiekszenie;
  }

  // Nawigacja
  /** Omnibox: tekst moze byc adresem URL albo fraza do wyszukiwarki. */
  nawiguj(tekst) {
    const karta = this._aktywna();
    if (!karta) return;
    karta.widok.webContents.loadURL(this._zinterpretuj(String(tekst || '').trim()));
  }

  _zinterpretuj(tekst) {
    if (!tekst) return 'lynx://start';
    // BEZPIECZENSTWO: schemat lynx:// tylko z bialej listy stron wewnetrznych.
    if (/^lynx:\/\//i.test(tekst)) {
      return /^lynx:\/\/[a-z0-9-]+\/?$/i.test(tekst) ? tekst.toLowerCase() : 'lynx://start';
    }
    if (/^https?:\/\/\S+$/i.test(tekst)) return this._wymusHttps(tekst);
    if (/^file:|^javascript:|^data:/i.test(tekst)) return 'lynx://start'; // zablokowane schematy
    // Wyglada jak domena (kropka, brak spacji) -> https://
    if (!/\s/.test(tekst) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(tekst)) {
      return 'https://' + tekst;
    }
    if (/^localhost(:\d+)?(\/\S*)?$/i.test(tekst)) return 'http://' + tekst;
    // "lex ustawa o VAT" -> Danaco LEX, z pominieciem wyszukiwarki domyslnej.
    const skrot = ustawienia.rozpoznajSkrot(tekst);
    if (skrot) return skrot.adres + encodeURIComponent(skrot.fraza);
    // Fraza -> wyszukiwarka z ustawien.
    const baza = ustawienia.pobierz('wyszukiwarka');
    return baza + encodeURIComponent(tekst);
  }

  /** Wymusza HTTPS dla adresu z omniboksu; localhost i LAN zostaja. */
  _wymusHttps(url) {
    if (ustawienia.pobierz('tylkoHttps') !== true) return url;
    if (!/^http:\/\//i.test(url)) return url;
    try {
      const host = new URL(url).hostname;
      if (host === 'localhost' || /^(10|127)\./.test(host)
          || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
        return url;
      }
    } catch { return url; }
    return url.replace(/^http:\/\//i, 'https://');
  }

  wstecz() { const k = this._aktywna(); if (k && k.widok.webContents.navigationHistory.canGoBack()) k.widok.webContents.navigationHistory.goBack(); }
  dalej() { const k = this._aktywna(); if (k && k.widok.webContents.navigationHistory.canGoForward()) k.widok.webContents.navigationHistory.goForward(); }
  /**
   * Spis nawigacji biezacej karty - dla menu pod prawym przyciskiem strzalek.
   * Zwraca najwyzej PAMIEC_STRZALEK pozycji w kazda strone, od najblizszej.
   */
  historiaNawigacji() {
    const k = this._aktywna();
    if (!k) return { wstecz: [], dalej: [] };
    const spis = k.widok.webContents.navigationHistory;
    const biezacy = spis.getActiveIndex();
    const wszystkie = spis.getAllEntries();
    const wpis = (indeks) => ({
      indeks,
      tytul: String(wszystkie[indeks].title || wszystkie[indeks].url).slice(0, 120),
      url: String(wszystkie[indeks].url || '').slice(0, 300),
    });
    const wstecz = [];
    for (let i = biezacy - 1; i >= 0 && wstecz.length < PAMIEC_STRZALEK; i -= 1) wstecz.push(wpis(i));
    const dalej = [];
    for (let i = biezacy + 1; i < wszystkie.length && dalej.length < PAMIEC_STRZALEK; i += 1) dalej.push(wpis(i));
    return { wstecz, dalej };
  }

  /** Skok do pozycji ze spisu nawigacji (menu strzalek). */
  idzDoWpisuNawigacji(indeks) {
    const k = this._aktywna();
    const numer = Number(indeks);
    if (!k || !Number.isInteger(numer)) return false;
    const spis = k.widok.webContents.navigationHistory;
    if (numer < 0 || numer >= spis.length()) return false;
    spis.goToIndex(numer);
    return true;
  }

  odswiez() { const k = this._aktywna(); if (k) k.widok.webContents.reload(); }
  odswiezBezPamieci() { const k = this._aktywna(); if (k) k.widok.webContents.reloadIgnoringCache(); }
  zatrzymaj() { const k = this._aktywna(); if (k) k.widok.webContents.stop(); }

  _zglosPelnyEkran(wlaczony) {
    if (typeof this.opcje.naPelnyEkranStrony === 'function') {
      this.opcje.naPelnyEkranStrony(wlaczony);
    }
  }

  /** Adres strony startowej z ustawien (Alt+Home). */
  _adresStartowy() {
    const adres = ustawienia.pobierz('stronaStartowa');
    return typeof adres === 'string' && adres.trim() ? adres.trim() : 'lynx://start';
  }

  _aktywna() { return this.karty.get(this.aktywnaId); }

  /** WebContents aktywnej karty - dla modulow zewnetrznych (czytnik, zrzuty). */
  aktywnaTresc() {
    const k = this._aktywna();
    return k && !k.widok.webContents.isDestroyed() ? k.widok.webContents : null;
  }

  // Widok dzielony
  /** Wlacza/wylacza widok dzielony z druga karta (domyslnie nastepna w pasku). */
  /**
   * Ustawia druga strone podzialu na wskazana karte - bez przelaczania.
   * Przy wylaczonym podziale wlacza go, przy wlaczonym podmienia strone;
   * karta upuszczona na uchwyt ma trafic obok, a nie zdjac widok dzielony.
   */
  ustawStroneDzielona(id) {
    const cel = Number(id);
    if (!this.karty.has(cel) || cel === this.aktywnaId) return false;
    if (this.podzialId != null && this.podzialId !== cel) {
      const stara = this.karty.get(this.podzialId);
      if (stara) stara.widok.setVisible(false);
    }
    this.podzialId = cel;
    this.karty.get(cel).widok.setVisible(true);
    this.okno.contentView.addChildView(this.karty.get(cel).widok);
    this._rozmiescWidoki();
    this._wyslijStan();
    return true;
  }

  przelaczPodzial(id) {
    if (this.podzialId != null) {
      const stara = this.karty.get(this.podzialId);
      if (stara) stara.widok.setVisible(false);
      this.podzialId = null;
    } else {
      const kandydat = id != null && this.karty.has(id) && id !== this.aktywnaId
        ? id
        : this.kolejnosc.find((x) => x !== this.aktywnaId);
      if (kandydat == null) return false;
      this.podzialId = kandydat;
      this.karty.get(kandydat).widok.setVisible(true);
      this.okno.contentView.addChildView(this.karty.get(kandydat).widok);
    }
    this._rozmiescWidoki();
    this._wyslijStan();
    return this.podzialId != null;
  }

  // Narzedzia deweloperskie i konsola
  /**
   * Wlacza/wylacza DevTools aktywnej karty. Tryb: 'prawo' | 'dol' | 'okno'.
   * Zwraca stan po przelaczeniu.
   */
  przelaczNarzedzia(tryb) {
    const karta = this._aktywna();
    if (!karta || karta.widok.webContents.isDestroyed()) return false;
    const wc = karta.widok.webContents;

    if (this.widokNarzedzi) {
      this._zamknijNarzedzia();
      return false;
    }

    // BaseWindow + WebContentsView: dokowane tryby openDevTools bywaja
    // ignorowane (sprawdzone - isDevToolsOpened zostawalo false). Pewna droga
    // jest wlasny widok gospodarza: setDevToolsWebContents + tryb 'detach',
    // a rozmieszczeniem zajmuje sie menedzer kart razem z kartami.
    const gospodarz = new WebContentsView();
    this.widokNarzedzi = gospodarz;
    this.trybNarzedzi = String(tryb || 'prawo');
    this.kartaNarzedzi = karta.id;
    this.okno.contentView.addChildView(gospodarz);
    wc.setDevToolsWebContents(gospodarz.webContents);
    wc.openDevTools({ mode: 'detach' });
    gospodarz.webContents.once('destroyed', () => {
      if (this.widokNarzedzi === gospodarz) this.widokNarzedzi = null;
    });
    wc.once('devtools-closed', () => {
      if (this.widokNarzedzi === gospodarz) this._zamknijNarzedzia();
    });
    this._rozmiescWidoki();
    return true;
  }

  /** Zamyka panel narzedzi i sprzata jego widok. */
  _zamknijNarzedzia() {
    const gospodarz = this.widokNarzedzi;
    this.widokNarzedzi = null;
    const karta = this.karty.get(this.kartaNarzedzi);
    this.kartaNarzedzi = null;
    if (karta && !karta.widok.webContents.isDestroyed()
        && karta.widok.webContents.isDevToolsOpened()) {
      karta.widok.webContents.closeDevTools();
    }
    if (gospodarz) {
      this.okno.contentView.removeChildView(gospodarz);
      if (!gospodarz.webContents.isDestroyed()) gospodarz.webContents.close();
    }
    this._rozmiescWidoki();
  }

  /** Czy DevTools aktywnej karty sa otwarte (stan przycisku w powloce). */
  czyNarzedzia() {
    return Boolean(this.widokNarzedzi);
  }

  /** Otwiera DevTools na elemencie pod kursorem (menu kontekstowe strony). */
  inspekcja(x, y) {
    const wc = this.aktywnaTresc();
    if (!wc) return false;
    wc.inspectElement(Math.round(Number(x) || 0), Math.round(Number(y) || 0));
    return true;
  }

  /** Wykonuje wyrazenie w kontekscie aktywnej karty (wiersz konsoli). */
  async wykonajSkrypt(kod) {
    const wc = this.aktywnaTresc();
    const tekst = String(kod || '').trim();
    if (!wc || !tekst) return { ok: false, blad: 'brak aktywnej karty' };
    // BEZPIECZENSTWO: na stronach lynx:// dziala uprzywilejowany most
    // (hasla, ustawienia, konta). Wiersz polecen sluzy do badania stron WWW,
    // wiec tam go nie wpuszczamy - wklejony skrypt siegnalby magazynu hasel.
    if (/^lynx:/i.test(wc.getURL())) {
      const opis = 'Wiersz poleceń nie działa na stronach wewnętrznych lynx:// '
        + '— mają uprzywilejowany most do danych przeglądarki.';
      this._dopiszKonsole(this._aktywna(), { poziom: 'error', tekst: opis });
      return { ok: false, blad: opis };
    }
    const karta = this._aktywna();
    this._dopiszKonsole(karta, { poziom: 'polecenie', tekst });
    try {
      // Wynik moze byc obiektem nieprzenoszalnym przez IPC - zwracamy tekst.
      // Kod wstrzykujemy JAKO SKRYPT, nie przez eval(): strony lynx:// maja
      // Content-Security-Policy bez 'unsafe-eval' i eval by tam nie przeszedl.
      const wynik = await wc.executeJavaScript(
        `(async () => { try { const w = await (${tekst}\n);
          return w === undefined ? 'undefined'
            : typeof w === 'string' ? w : JSON.stringify(w, null, 2); }
          catch (e) { return 'BLAD: ' + (e && e.message ? e.message : String(e)); } })()`,
        true,
      );
      const napis = wynik === undefined ? 'undefined' : String(wynik);
      this._dopiszKonsole(karta, { poziom: napis.startsWith('BLAD:') ? 'error' : 'wynik', tekst: napis });
      return { ok: !napis.startsWith('BLAD:'), wynik: napis };
    } catch (e) {
      const opis = e && e.message ? e.message : String(e);
      this._dopiszKonsole(karta, { poziom: 'error', tekst: opis });
      return { ok: false, blad: opis };
    }
  }

  /** Bufor konsoli aktywnej karty (najstarsze pierwsze). */
  konsolaLista() {
    const k = this._aktywna();
    return k ? k.konsola.slice() : [];
  }

  /** Czysci bufor konsoli aktywnej karty. */
  konsolaWyczysc() {
    const k = this._aktywna();
    if (k) k.konsola = [];
    this._doUI('ui:konsola', []);
  }

  _dopiszKonsole(karta, wpis) {
    if (!karta) return;
    karta.konsola.push({
      poziom: String(wpis.poziom == null ? 'info' : wpis.poziom),
      tekst: String(wpis.tekst == null ? '' : wpis.tekst),
      linia: Number(wpis.linia) || 0,
      zrodlo: String(wpis.zrodlo || ''),
      czas: Date.now(),
    });
    if (karta.konsola.length > POJEMNOSC_KONSOLI) {
      karta.konsola = karta.konsola.slice(-POJEMNOSC_KONSOLI);
    }
    if (karta.id === this.aktywnaId) this._doUI('ui:konsola', karta.konsola.slice(-1));
  }

  /** Przelacza uklad podzialu (obok siebie <-> jeden nad drugim). */
  ukladPodzialu(uklad) {
    const nowy = uklad === 'pion' || uklad === 'poziom'
      ? uklad
      : (this.podzialUklad === 'pion' ? 'poziom' : 'pion');
    this.podzialUklad = nowy;
    this._rozmiescWidoki();
    this._wyslijStan();
    return nowy;
  }

  /** Ustawia udzial pierwszego widoku w podziale (suwak proporcji). */
  proporcjaPodzialu(udzial) {
    const wartosc = Number(udzial);
    if (!Number.isFinite(wartosc)) return this.podzialProporcja;
    this.podzialProporcja = Math.min(0.8, Math.max(0.2, wartosc));
    this._rozmiescWidoki();
    this._wyslijStan();
    return this.podzialProporcja;
  }

  /** Zamienia miejscami karte aktywna i druga karte podzialu. */
  zamienPodzial() {
    if (this.podzialId == null) return false;
    const druga = this.podzialId;
    const pierwsza = this.aktywnaId;
    this.podzialId = pierwsza;
    this.aktywnaId = druga;
    const k = this.karty.get(druga);
    if (k) k.ostatniaAktywnosc = Date.now();
    this._rozmiescWidoki();
    this._wyslijStan();
    return true;
  }

  /** Stan widoku dzielonego dla powloki. */
  stanPodzialu() {
    return {
      wlaczony: this.podzialId != null,
      druga: this.podzialId,
      uklad: this.podzialUklad,
      proporcja: this.podzialProporcja,
      uchwyt: this.uchwytPodzialu,
    };
  }

  // Znajdowanie na stronie
  /**
   * Znajdowanie na stronie. PIERWSZE szukanie frazy idzie bez pola `findNext`,
   * przejscia miedzy trafieniami z `findNext: true`; jawne `false` gasi licznik.
   */
  znajdz(fraza, opcje) {
    const wc = this.aktywnaTresc();
    if (!wc) return;
    const tekst = String(fraza || '');
    if (!tekst) { this.zakonczZnajdowanie(); return; }

    const o = opcje || {};
    const wielkoscLiter = Boolean(o.wielkoscLiter);
    const tenSamZapyt = this._szukane === tekst && this._szukaneWielkosc === wielkoscLiter;

    if (tenSamZapyt && o.nastepny) {
      wc.findInPage(tekst, { forward: !o.wstecz, findNext: true, matchCase: wielkoscLiter });
      return;
    }
    this._szukane = tekst;
    this._szukaneWielkosc = wielkoscLiter;
    wc.findInPage(tekst, { matchCase: wielkoscLiter });
  }

  zakonczZnajdowanie() {
    this._szukane = null;
    this._szukaneWielkosc = false;
    const wc = this.aktywnaTresc();
    if (wc) wc.stopFindInPage('clearSelection');
  }

  // Sesja (przestrzenie robocze)
  /** Serializuje otwarte karty do zapisu przestrzeni roboczej. */
  zrzucSesje() {
    return this.kolejnosc
      .map((id) => this.karty.get(id))
      .filter((k) => k && !k.prywatna && /^(https?|lynx):/i.test(k.urlUspiony || k.url))
      .map((k) => ({
        url: k.urlUspiony || k.url,
        tytul: k.tytul,
        przypieta: k.przypieta,
        grupa: k.grupa,
      }));
  }

  /** Otwiera karty z zapisanej sesji; pierwsza staje sie aktywna. */
  odtworzSesje(pozycje) {
    if (!Array.isArray(pozycje) || pozycje.length === 0) return 0;
    let pierwsza = null;
    const odtworzone = [];
    for (const p of pozycje) {
      const id = this.nowaKarta(p.url, { przypieta: Boolean(p.przypieta), grupa: p.grupa || null, wTle: true });
      odtworzone.push(id);
      if (pierwsza == null) pierwsza = id;
    }
    // Zapamietane do ewentualnego przelaczenia kontekstu (przestrzenie).
    this._ostatnioOdtworzone = odtworzone;
    if (pierwsza != null) this.przelaczKarte(pierwsza);
    return pozycje.length;
  }

  /** Zamyka karty spoza ostatnio odtworzonego zestawu (przypiete zostaja). */
  zamknijPozaOdtworzonymi() {
    const zostawic = new Set(this._ostatnioOdtworzone || []);
    if (!zostawic.size) return 0;
    let zamkniete = 0;
    for (const id of [...this.kolejnosc]) {
      if (zostawic.has(id)) continue;
      const k = this.karty.get(id);
      if (!k || k.przypieta) continue;
      this.zamknijKarte(id);
      zamkniete += 1;
    }
    return zamkniete;
  }

  // Zdarzenia stanu
  _podepnijZdarzenia(karta) {
    const wc = karta.widok.webContents;

    // Identyfikator zapamietany z gory: po zniszczeniu webContents nie da sie
    // go juz odczytac, a bufory diagnostyczne trzymane per tresc zostawaly
    // w pamieci, gdy karta znikala inaczej niz przez zamknijKarte.
    const idTresci = wc.id;
    wc.once('destroyed', () => {
      mieszanaTresc.wyczysc(idTresci);
      if (this.opcje && typeof this.opcje.zwolnijBufory === 'function') {
        this.opcje.zwolnijBufory(idTresci);
      }
    });

    // Pelny ekran zadany przez strone (odtwarzacz wideo): powloka musi zniknac,
    // inaczej obraz zostaje przyciety paskiem kart.
    wc.on('enter-html-full-screen', () => this._zglosPelnyEkran(true));
    wc.on('leave-html-full-screen', () => this._zglosPelnyEkran(false));

    // Alt+strzalki i Alt+Home to skroty przegladarki, nie strony - Electron ich
    // nie zna, wiec obslugujemy je zanim klawisz trafi do dokumentu.
    wc.on('before-input-event', (zdarzenie, wejscie) => {
      // 'CmdOrCtrl+Plus' nie lapie '=' — Ctrl bez Shifta (§9 architektury).
      if (wejscie.type === 'keyDown' && wejscie.control && !wejscie.alt && !wejscie.meta
          && wejscie.key === '=') {
        zdarzenie.preventDefault();
        this.powiekszenie(karta.id, 1);
        return;
      }
      if (wejscie.type !== 'keyDown' || !wejscie.alt || wejscie.control || wejscie.meta) return;
      const nawigacja = wc.navigationHistory;
      if (wejscie.key === 'ArrowLeft' && nawigacja.canGoBack()) {
        zdarzenie.preventDefault();
        nawigacja.goBack();
      } else if (wejscie.key === 'ArrowRight' && nawigacja.canGoForward()) {
        zdarzenie.preventDefault();
        nawigacja.goForward();
      } else if (wejscie.key === 'Home') {
        zdarzenie.preventDefault();
        wc.loadURL(this._adresStartowy());
      }
    });
    wc.on('page-title-updated', (_zd, tytul) => {
      if (karta.uspiona) return; // tytul strony startowej nie zastepuje zapamietanego
      karta.tytul = tytul;
      this._zapiszHistorie(karta, karta.url, tytul); // uzupelnij tytul biezacego wpisu
      this._wyslijStan();
    });
    wc.on('page-favicon-updated', (_zd, adresy) => {
      const adres = Array.isArray(adresy) && adresy.length ? adresy[0] : null;
      if (!adres) { karta.favikona = null; this._wyslijStan(); return; }
      // Karta prywatna ikony nie pobiera: favikony.pobierz idzie sesja domyslna,
      // wiec zadanie niosloby ciasteczka profilu glownego, a odpowiedz ladowala
      // w pamieci podrecznej sesji trwalej.
      if (karta.prywatna) { karta.favikona = null; this._wyslijStan(); return; }
      // Ikone sciaga proces glowny i podaje jako data: URI (powloka nie moze).
      favikony.pobierz(adres).then((dane) => {
        if (!this.karty.has(karta.id)) return;
        karta.favikona = dane;
        this._wyslijStan();
      });
    });
    // Nieudana nawigacja i awaria renderera: dotad karta zostawala pusta bez
    // slowa wyjasnienia (audyt 16.09.2026). Teraz powloka dostaje komunikat
    // z przyczyna i adresem, a karta - tytul mowiacy, co sie stalo.
    wc.on('did-fail-load', (_zd, kod, opis, url, glownaRamka) => {
      // -3 to ABORTED: zwykle wlasne przerwanie nawigacji, nie awaria.
      if (!glownaRamka || kod === -3) return;
      karta.laduje = false;
      karta.tytul = 'Nie wczytano strony';
      this._doUI('ui:powiadomienie', {
        rodzaj: 'blad',
        tekst: 'Nie udało się wczytać ' + (url || 'strony') + ' — ' + (opis || 'błąd sieci')
          + ' (' + kod + ')',
      });
      this._wyslijStan();
    });
    wc.on('render-process-gone', (_zd, szczegoly) => {
      karta.laduje = false;
      karta.tytul = 'Karta przestała działać';
      this._doUI('ui:powiadomienie', {
        rodzaj: 'blad',
        tekst: 'Karta przestała działać (' + (szczegoly && szczegoly.reason ? szczegoly.reason : 'nieznany powód')
          + '). Odśwież ją skrótem Ctrl+R.',
      });
      this._wyslijStan();
    });
    wc.on('did-start-loading', () => { karta.laduje = true; this._wyslijStan(); });
    wc.on('did-stop-loading', () => { karta.laduje = false; this._wyslijStan(); });
    wc.on('did-navigate', (_zd, url) => {
      karta.url = url;
      karta.ostatniaAktywnosc = Date.now();
      mieszanaTresc.wyczysc(wc.id);
      // Powiekszenie zapamietane dla tej witryny; brak wpisu oznacza 100%.
      const zapamietane = magazynPowiekszen.dane.witryny[_hostAdresu(url)] || 1;
      if (zapamietane !== karta.powiekszenie) {
        karta.powiekszenie = zapamietane;
        wc.setZoomFactor(zapamietane);
      }
      // Tytul dojdzie pozniej: uzupelni go page-title-updated w tym samym wpisie.
      const tytulWpisu = karta.tytul === TYTUL_ZASTEPCZY ? '' : karta.tytul;
      this._zapiszHistorie(karta, url, tytulWpisu);
      this._wyslijStan();
    });
    wc.on('did-navigate-in-page', (_zd, url) => { karta.url = url; this._wyslijStan(); });
    wc.on('found-in-page', (_zd, wynik) => {
      // Druga ramka z zerem dla tego samego zadania to wygaszenie, nie brak
      // trafien; prawdziwe "brak wynikow" przychodzi jako pierwsza ramka.
      if (wynik.matches === 0 && karta.zadanieZTrafieniami === wynik.requestId) return;
      if (wynik.matches > 0) karta.zadanieZTrafieniami = wynik.requestId;
      this._doUI('ui:znaleziono', {
        aktywny: wynik.activeMatchOrdinal,
        wszystkie: wynik.matches,
      });
    });
    // Odtwarzanie dzwieku: kropka glosnika w pasku kart.
    wc.on('media-started-playing', () => { karta.gra = true; this._wyslijStan(); });
    wc.on('media-paused', () => { karta.gra = false; this._wyslijStan(); });

    // Konsola strony trafia do bufora karty: panel inspekcji czyta ja bez
    // otwierania DevTools. Electron podaje nowy ksztalt zdarzenia (obiekt z
    // polami) oraz stary (kolejne argumenty) - obslugujemy oba.
    wc.on('console-message', (zdarzenie, poziom, tekst, linia, zrodlo) => {
      const z = zdarzenie && typeof zdarzenie === 'object' ? zdarzenie : {};
      this._dopiszKonsole(karta, {
        poziom: z.level != null ? z.level : poziom,
        tekst: z.message != null ? z.message : tekst,
        linia: z.lineNumber != null ? z.lineNumber : linia,
        zrodlo: z.sourceId != null ? z.sourceId : zrodlo,
      });
    });
  }

  /**
   * Zapisuje odwiedziny do historii. Prywatnosc rozstrzyga KARTA, ktora
   * nawigowala - nie aktywna: karta w tle potrafi nawigowac sama.
   */
  _zapiszHistorie(karta, url, tytul) {
    if (ustawienia.pobierz('historiaWlaczona') === false) return;
    if (!karta || karta.prywatna) return; // karta prywatna nie zostawia sladu
    historia.dodaj(url, tytul);
  }

  /** Informacje o aktywnej karcie (dla przelaczania zakladki, gwiazdki). */
  aktywnaInfo() {
    const k = this._aktywna();
    return k ? { url: k.url, tytul: k.tytul, prywatna: Boolean(k.prywatna) } : null;
  }

  /** Czy aktywna karta jest prywatna (jej tresc nie opuszcza przegladarki). */
  czyAktywnaPrywatna() {
    const k = this._aktywna();
    return Boolean(k && k.prywatna);
  }

  /** Wskaznik klodki: schemat URL, wyjatki certyfikatow i tresc mieszana. */
  _stanBezpieczenstwa(url, karta) {
    try {
      const u = new URL(url);
      if (u.protocol === 'lynx:') return 'lokalna';
      if (u.protocol === 'https:') {
        // Najciezszy stan pierwszy: wyjatek certyfikatu maskowal tresc aktywna.
        const mieszana = karta && karta.widok
          ? mieszanaTresc.stan(karta.widok.webContents.id) : 'brak';
        if (mieszana === 'aktywna') return 'niebezpieczna';
        if (mieszana === 'bierna' || certyfikaty.czyWyjatek(u.hostname)) return 'ostrzezenie';
        return 'bezpieczna';
      }
      return 'niebezpieczna';
    } catch {
      return 'nieznana';
    }
  }

  _doUI(kanal, dane) {
    if (!this.widokUI || this.widokUI.webContents.isDestroyed()) return;
    this.widokUI.webContents.send(kanal, dane);
  }

  /** Publiczne ponowne wyslanie stanu (np. gdy widok UI skonczy sie ladowac). */
  wyslijStan() { this._wyslijStan(); }

  /** Spis kart do podpowiedzi omniboksu (bez kart prywatnych). */
  spisKart() {
    return this.kolejnosc
      .map((id) => this.karty.get(id))
      .filter((k) => k && !k.prywatna)
      .map((k) => ({
        id: k.id,
        tytul: (k.uspiona ? k.tytulUspiony : k.tytul) || k.url || '',
        url: k.uspiona && k.urlUspiony ? k.urlUspiony : k.url,
        aktywna: k.id === this.aktywnaId,
      }));
  }

  _wyslijStan() {
    const lista = this.kolejnosc
      .map((id) => this.karty.get(id))
      .filter(Boolean)
      .map((k) => ({
        id: k.id,
        tytul: (k.uspiona ? k.tytulUspiony : k.tytul) || k.url || TYTUL_ZASTEPCZY,
        url: k.uspiona && k.urlUspiony ? k.urlUspiony : k.url,
        favikona: k.favikona,
        laduje: k.laduje,
        aktywna: k.id === this.aktywnaId,
        wPodziale: k.id === this.podzialId,
        przypieta: k.przypieta,
        wyciszona: k.wyciszona,
        gra: Boolean(k.gra),
        uspiona: k.uspiona,
        prywatna: k.prywatna,
        grupa: k.grupa,
        powiekszenie: k.powiekszenie,
        bezpieczenstwo: this._stanBezpieczenstwa(k.url, k),
        zakladka: zakladki.czyZakladka(k.url), // stan gwiazdki w pasku adresu
        mozeWstecz: k.widok.webContents.navigationHistory.canGoBack(),
        mozeDalej: k.widok.webContents.navigationHistory.canGoForward(),
      }));
    this._doUI('ui:karty', lista);
  }
}

module.exports = { MenedzerKart, POZIOMY_POWIEKSZENIA };
