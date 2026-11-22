// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - klient rdzenia Danaco AI: cztery rownolegle tory kont.
// Kazdy tor ma po stronie serwera wlasna sesje Claude Code CLI, wiec biegi ida
// jednoczesnie i nie dziela ani kolejki, ani pamieci rozmowy.
// Protokol, tory i konfiguracja: dokumentacja/ARCHITEKTURA.md, sekcja 2.

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dziennik } = require('./dziennik');
const dz = dziennik('ai-rdzen');

/**
 * Miejsca, w ktorych szukamy tokenu rdzenia AI - po kolei. Zaden z nich nie
 * lezy w repozytorium: plik wydania powstaje przy budowie pakietu (decyzja
 * Operatora o instalacji bezobslugowej), plik profilu zaklada Operator na
 * stacji, plik uslugi istnieje tylko na maszynie z rdzeniem.
 */
function _plikiTokenu() {
  const kandydaci = [];
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      kandydaci.push(path.join(app.getPath('userData'), 'ai-token'));
    }
  } catch { /* poza procesem glownym */ }
  kandydaci.push(path.join(__dirname, 'konfiguracja-wydania', 'token'));
  if (process.resourcesPath) {
    kandydaci.push(path.join(process.resourcesPath, 'konfiguracja-wydania', 'token'));
  }
  kandydaci.push(path.join(__dirname, '..', '..', 'ai', 'konfiguracja', 'token'));
  return kandydaci;
}

/**
 * Token rdzenia AI. Kolejnosc: ustawienie Operatora, zmienna srodowiskowa,
 * plik uslugi na tej samej maszynie. W pakiecie NIE ma zadnego tokenu wpisanego
 * na sztywno - sekret w kodzie wyciekal razem z kazdym wydaniem (audyt 16.09.2026).
 */
function _token(u) {
  // Tylko `aiToken`: `rdzenToken` nalezy do innej uslugi (eadmin-core, port 8790)
  // i wyslany tutaj konczyl sie odmowa uwierzytelnienia.
  if (typeof u.aiToken === 'string' && u.aiToken.trim()) return u.aiToken.trim();
  const zmienna = String(process.env.LYNX_AI_TOKEN || '').trim();
  if (zmienna) return zmienna;
  for (const plik of _plikiTokenu()) {
    try {
      const zPliku = fs.readFileSync(plik, 'utf8').trim();
      if (zPliku) return zPliku;
    } catch { /* brak pliku albo brak praw - probujemy kolejny */ }
  }
  return '';
}

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;
const PING_MS = 25000;

/** Tor domyslny, gdy powloka nie wskaze innego. */
/** Ile polecen offline pamietamy, zanim zaczniemy odrzucac najstarsze. */
const POJEMNOSC_KOLEJKI = 50;
const TOR_DOMYSLNY = 'core';

// mTLS (obrona w glebi; aktywne TYLKO gdy material dostepny)
const KATALOG_TLS = (() => {
  const kandydaci = [path.join(__dirname, 'tls')];
  if (process.resourcesPath) kandydaci.push(path.join(process.resourcesPath, 'tls'));
  for (const k of kandydaci) {
    try { if (fs.statSync(k).isDirectory()) return k; } catch { /* nastepny kandydat */ }
  }
  return kandydaci[0];
})();

/** Zwraca sciezki materialu mTLS ({ca, cert, klucz}) albo null, gdy niekompletny. */
function materialTls(ustawienia) {
  const u = ustawienia || {};
  const ca = process.env.LYNX_RDZEN_TLS_CA || u.rdzenTlsCa || path.join(KATALOG_TLS, 'ca.crt');
  const cert = process.env.LYNX_RDZEN_TLS_CERT || u.rdzenTlsCert || path.join(KATALOG_TLS, 'klient-lynx.crt');
  const klucz = process.env.LYNX_RDZEN_TLS_KLUCZ || u.rdzenTlsKlucz || path.join(KATALOG_TLS, 'klient-lynx.klucz');
  try {
    if (fs.statSync(ca).isFile() && fs.statSync(cert).isFile() && fs.statSync(klucz).isFile()) {
      return { ca, cert, klucz };
    }
  } catch { /* brak materialu -> null */ }
  return null;
}

// Rdzen AI nasluchuje po ws:// na lacze WireGuard. Kanal wss:// z mTLS jest
// obslugiwany, ale WYLACZNIE gdy operator wpisze taki adres w ustawieniach -
// samo posiadanie materialu kryptograficznego go nie wlacza. Automatyczne
// podnoszenie schematu zrywalo polaczenie z usluga, ktora TLS nie ma.
const DOMYSLNE_ADRESY = ['ws://10.66.0.1:8791', 'ws://127.0.0.1:8791'];

/**
 * Adresy, po ktorych token moze isc jawnym ws://: petla lokalna i sieci
 * prywatne (RFC 1918, link-local, ULA IPv6) - w tym tunel WireGuard wdrozenia.
 */
const ADRESY_LOKALNE = [
  /^127\./, /^localhost$/, /^::1$/,
  /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./, /^f[cd][0-9a-f]{2}:/, /^fe80:/,
];

class KlientAI {
  /**
   * @param {() => object} pobierzUstawienia synchroniczny odczyt ustawien
   * @param {(zdarzenie: object) => void} wyslijDoUI przekazuje zdarzenie do powloki UI
   */
  constructor(pobierzUstawienia, wyslijDoUI) {
    this._pobierzUstawienia = pobierzUstawienia;
    this._wyslijDoUI = typeof wyslijDoUI === 'function' ? wyslijDoUI : () => {};
    this._ws = null;
    this._stan = 'rozlaczony';
    this._backoff = MIN_BACKOFF_MS;
    this._proba = 0;
    this._timerReconnect = null;
    this._timerPing = null;
    this._recznieZamkniete = true;
    this._aktywnyAdres = null;
    this._powitanie = null;
    /** Opis torow zwrocony przez serwer: [{id, etykieta, email, model, stan}]. */
    this._tory = [];
    /** Ostatni znany stan kazdego toru; ramki `stan` przychodza asynchronicznie. */
    this._stanyTorow = {};
    /** Kolejka polecen na czas braku polaczenia (z zachowaniem kolejnosci). */
    this._kolejka = [];
  }

  // API publiczne
  polacz() {
    this._recznieZamkniete = false;
    this._wyczyscTimery();
    this._zamknijSocket();
    this._backoff = MIN_BACKOFF_MS;
    this._proba = 0;
    this._otworz();
  }

  rozlacz() {
    this._recznieZamkniete = true;
    this._wyczyscTimery();
    this._zamknijSocket();
    this._ustawStan('rozlaczony');
  }

  /**
   * Zleca bieg w wybranym torze.
   * @param {string} tekst polecenie
   * @param {{tor?: string, katalog?: string, kontekst?: object}} [opcje]
   * @returns {'wyslano'|'w-kolejce'}
   */
  polecenie(tekst, opcje) {
    const o = opcje || {};
    const ramka = {
      typ: 'polecenie',
      tor: String(o.tor || TOR_DOMYSLNY),
      tekst: String(tekst == null ? '' : tekst),
    };
    if (typeof o.katalog === 'string' && o.katalog) ramka.katalog = o.katalog;
    if (o.kontekst && typeof o.kontekst === 'object') ramka.kontekst = o.kontekst;

    if (this._wyslijRamke(ramka)) return 'wyslano';
    // Kolejka offline ma gorna granice: bez niej kilkaset polecen wpisanych
    // przy zerwanym laczu poszloby jednym ciagiem po powrocie (audyt 16.09.2026).
    this._kolejka.push(ramka);
    if (this._kolejka.length > POJEMNOSC_KOLEJKI) {
      const usuniete = this._kolejka.splice(0, this._kolejka.length - POJEMNOSC_KOLEJKI);
      this._wyslijDoUI({
        typ: 'kolejka-przycieta',
        usuniete: usuniete.length,
        tekst: 'Kolejka offline przekroczyła ' + POJEMNOSC_KOLEJKI + ' poleceń — '
          + usuniete.length + ' najstarszych odrzucono.',
      });
    }
    return 'w-kolejce';
  }

  stop(tor) { return this._wyslijRamke({ typ: 'stop', tor: String(tor || TOR_DOMYSLNY) }); }
  stan(tor) { return this._wyslijRamke({ typ: 'stan', tor: String(tor || TOR_DOMYSLNY) }); }
  historia(tor) { return this._wyslijRamke({ typ: 'historia', tor: String(tor || TOR_DOMYSLNY) }); }
  nowaRozmowa(tor) { return this._wyslijRamke({ typ: 'nowa_rozmowa', tor: String(tor || TOR_DOMYSLNY) }); }
  odswiezKonta() { return this._wyslijRamke({ typ: 'konta' }); }

  pamiec(akcja, nazwa) {
    const ramka = { typ: 'pamiec', akcja: String(akcja || 'lista') };
    if (nazwa) ramka.nazwa = String(nazwa);
    return this._wyslijRamke(ramka);
  }

  /** Biezacy stan polaczenia i opis torow (dla nowo otwartego panelu). */
  stanBiezacy() {
    return {
      stan: this._stan,
      adres: this._aktywnyAdres,
      powitanie: this._powitanie,
      tory: this._tory.slice(),
      stanyTorow: { ...this._stanyTorow },
      wKolejce: this._kolejka.length,
    };
  }

  // Cykl polaczenia
  _adresy() {
    const u = this._pobierzUstawienia() || {};
    const lista = [];
    for (const klucz of ['aiUrl', 'aiUrlZapasowy']) {
      const v = u[klucz];
      if (typeof v === 'string' && v.trim()) lista.push(v.trim());
    }
    return lista.length ? lista : DOMYSLNE_ADRESY.slice();
  }

  _otworz() {
    const adresy = this._adresy();
    const adres = adresy[this._proba % adresy.length];
    this._aktywnyAdres = adres;
    this._ustawStan('laczenie');

    let ws;
    if (/^wss:\/\//i.test(adres)) {
      const material = materialTls(this._pobierzUstawienia() || {});
      if (!material) {
        this._ustawStan('offline');
        this._wyslijDoUI({ typ: 'blad', kod: 'brak_materialu_tls',
          komunikat: 'Adres rdzenia AI to wss://, ale brak kompletu materialu mTLS w ' + KATALOG_TLS + '.' });
        this._proba += 1;
        this._zaplanujReconnect();
        return;
      }
      let WsKlient;
      try { WsKlient = require('ws').WebSocket; }
      catch {
        this._ustawStan('offline');
        this._wyslijDoUI({ typ: 'blad', kod: 'brak_biblioteki_ws',
          komunikat: 'Brak biblioteki "ws" wymaganej dla wss:// + mTLS.' });
        this._proba += 1;
        this._zaplanujReconnect();
        return;
      }
      try {
        ws = new WsKlient(adres, {
          ca: fs.readFileSync(material.ca),
          cert: fs.readFileSync(material.cert),
          key: fs.readFileSync(material.klucz),
          minVersion: 'TLSv1.2',
        });
      } catch {
        this._proba += 1;
        this._zaplanujReconnect();
        return;
      }
    } else {
      if (typeof WebSocket !== 'function') {
        this._ustawStan('offline');
        this._wyslijDoUI({ typ: 'blad', kod: 'brak_websocket',
          komunikat: 'Srodowisko procesu glownego nie udostepnia klienta WebSocket.' });
        return;
      }
      try { ws = new WebSocket(adres); }
      catch {
        this._proba += 1;
        this._zaplanujReconnect();
        return;
      }
    }
    this._ws = ws;
    ws.addEventListener('open', () => this._naOtwarcie());
    ws.addEventListener('message', (zd) => this._naWiadomosc(zd.data));
    ws.addEventListener('close', () => this._naZamkniecie());
    ws.addEventListener('error', () => { /* po bledzie i tak przyjdzie 'close' */ });
  }

  /**
   * Czy wolno wyslac token na biezacy adres. Po ws:// token idzie jawnym
   * tekstem, wiec w sieci publicznej wymaga jawnej zgody Operatora. Petla
   * lokalna i adresy prywatne (w tym tunel WireGuard 10.66.0.0/16, ktorym
   * chodzi wdrozenie) sa dozwolone: ruch i tak nie wychodzi poza lacze
   * szyfrowane tunelem albo poza sama stacje.
   */
  _tokenDozwolony(ustawieniaAI) {
    const adres = String(this._aktywnyAdres || '');
    if (!/^ws:\/\//i.test(adres)) return true;
    let host = '';
    try { host = new URL(adres).hostname.toLowerCase().replace(/^\[|\]$/g, ''); }
    catch { return false; }
    if (ADRESY_LOKALNE.some((wzor) => wzor.test(host))) return true;
    return Boolean(ustawieniaAI && ustawieniaAI.aiTokenPoJawnymWs);
  }

  _naOtwarcie() {
    const u = this._pobierzUstawienia() || {};
    const token = _token(u);
    if (token && !this._tokenDozwolony(u)) {
      this._wyslijDoUI({ typ: 'blad', kod: 'token_po_jawnym_ws',
        komunikat: 'Token rdzenia AI nie zostal wyslany: adres ' + this._aktywnyAdres
          + ' to ws:// poza petla lokalna. Wlacz zgode w ustawieniach albo uzyj wss://.' });
      // Sesja bez tokenu i tak zostanie odrzucona przez rdzen - zamykamy ja
      // od razu, zamiast utrzymywac martwe polaczenie z pingiem.
      try { this._ws.close(); } catch { /* juz zamkniete */ }
      return;
    }
    if (!token) {
      dz.ostrzezenie('brak tokenu rdzenia AI - ustaw go na lynx://ustawienia'
        + ' albo w zmiennej LYNX_AI_TOKEN');
    }
    this._wyslijRamke({ typ: 'uwierzytelnij', token, klient: 'danaco-lynx' });
    this._uruchomPing();
  }

  _naWiadomosc(dane) {
    let w;
    try { w = JSON.parse(typeof dane === 'string' ? dane : String(dane)); }
    catch { return; }
    if (!w || typeof w.typ !== 'string') return;

    if (w.typ === 'powitanie') {
      if (w.ok) {
        this._powitanie = w;
        this._backoff = MIN_BACKOFF_MS;
        this._proba = 0;
        this._ustawStan('online');
        if (Array.isArray(w.tory)) this._tory = w.tory;
        else this.odswiezKonta();
        this._oproznijKolejke();
      } else {
        this._ustawStan('offline');
      }
      this._wyslijDoUI(w);
      return;
    }
    if (w.typ === 'konta') {
      if (Array.isArray(w.tory)) this._tory = w.tory;
      this._wyslijDoUI(w);
      return;
    }
    if (w.typ === 'stan') {
      if (w.tor) this._stanyTorow[w.tor] = w;
      if (Array.isArray(w.tory)) {
        for (const t of w.tory) if (t && t.tor) this._stanyTorow[t.tor] = t;
      }
      this._wyslijDoUI(w);
      return;
    }
    if (w.typ === 'pong') return;
    this._wyslijDoUI(w);
  }

  /** Wysyla polecenia, ktore czekaly na polaczenie (z zachowaniem kolejnosci). */
  _oproznijKolejke() {
    const doWyslania = this._kolejka.splice(0, this._kolejka.length);
    const niewyslane = [];
    for (const ramka of doWyslania) {
      if (this._wyslijRamke(ramka)) {
        this._wyslijDoUI({ typ: 'wyslano-z-kolejki', tor: ramka.tor, tekst: ramka.tekst });
      } else {
        // Nieudane wracaja na POCZATEK i w swojej kolejnosci: push odwracal
        // porzadek FIFO, gdy lacze padalo w trakcie oprozniania kolejki.
        niewyslane.push(ramka);
      }
    }
    if (niewyslane.length) this._kolejka.unshift(...niewyslane);
  }

  _naZamkniecie() {
    this._zatrzymajPing();
    this._ws = null;
    this._powitanie = null;
    if (this._recznieZamkniete) { this._ustawStan('rozlaczony'); return; }
    this._ustawStan('offline');
    this._proba += 1;
    this._zaplanujReconnect();
  }

  _zaplanujReconnect() {
    if (this._recznieZamkniete || this._timerReconnect) return;
    const adresy = this._adresy();
    const wProbie = this._proba % adresy.length;
    const czekaj = wProbie === 0 ? this._backoff : 400;
    this._timerReconnect = setTimeout(() => {
      this._timerReconnect = null;
      this._otworz();
    }, czekaj);
    if (wProbie === 0) this._backoff = Math.min(this._backoff * 2, MAX_BACKOFF_MS);
  }

  _wyslijRamke(obiekt) {
    const ws = this._ws;
    if (!ws || ws.readyState !== 1 /* OPEN */) return false;
    try { ws.send(JSON.stringify(obiekt)); return true; }
    catch { return false; }
  }

  // Pomocnicze
  _ustawStan(nowy) {
    if (this._stan === nowy) return;
    this._stan = nowy;
    dz.informacja('stan polaczenia:', nowy,
      this._aktywnyAdres ? '(' + this._aktywnyAdres + ')' : '');
    this._wyslijDoUI({ typ: 'polaczenie', stan: nowy, adres: this._aktywnyAdres });
  }

  _uruchomPing() {
    this._zatrzymajPing();
    this._timerPing = setInterval(() => this._wyslijRamke({ typ: 'ping' }), PING_MS);
  }
  _zatrzymajPing() {
    if (this._timerPing) { clearInterval(this._timerPing); this._timerPing = null; }
  }
  _wyczyscTimery() {
    if (this._timerReconnect) { clearTimeout(this._timerReconnect); this._timerReconnect = null; }
    this._zatrzymajPing();
  }
  _zamknijSocket() {
    const ws = this._ws;
    this._ws = null;
    if (!ws) return;
    try { ws.close(); } catch { /* ignorowane */ }
  }
}

module.exports = { KlientAI, DOMYSLNE_ADRESY, TOR_DOMYSLNY };
