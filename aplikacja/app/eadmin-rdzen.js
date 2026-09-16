// =============================================================================
// Danaco Lynx - klient WebSocket RDZENIA danaco-eadmin-core (model M1)
//
// Dziala w PROCESIE GLOWNYM (Node). Renderer powloki UI nie moze otworzyc
// gniazda WS (sandbox + CSP), dlatego socket zyje tutaj, a strumien zdarzen
// biegu jest przekazywany do powloki przez IPC (kanal 'eadmin:zdarzenie').
//
// Protokol (patrz /opt/danaco/eadmin-core/README.md):
//   klient -> rdzen: uwierzytelnij / polecenie / stan / historia / pamiec / stop / ping
//   rdzen -> klient: powitanie / przyjeto / start / delta / myslenie / narzedzie /
//                    wynik / blad / stan / historia / pamiec / pong
//
// Uzgodnienie: po otwarciu WS wysylamy {typ:'uwierzytelnij', token}. Serwer
// odpowiada 'powitanie' (ok:true) albo zamyka polaczenie przy zlym tokenie.
//
// Adresy: rdzenUrl (domyslnie ws://10.66.0.1:8790) z fallbackiem
// rdzenUrlZapasowy (ws://127.0.0.1:8790). Rotacja adresow + wykladniczy backoff.
// mTLS: gdy dostepny material w <app>/tls/ (albo LYNX_RDZEN_TLS_*), znane
// adresy rdzenia sa podnoszone do wss:// i polaczenie idzie biblioteka `ws`
// z certyfikatem klienta (CN=danaco-lynx); bez materialu — czysty ws://.
//
// Stany polaczenia (syntetyczne zdarzenie {typ:'polaczenie', stan}):
//   'rozlaczony' | 'laczenie' | 'online' | 'offline'
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MIN_BACKOFF_MS = 1000;   // pierwsze ponowienie
const MAX_BACKOFF_MS = 15000;  // gorny limit odstepu
const PING_MS = 25000;         // utrzymanie polaczenia

// ── mTLS rdzenia (obrona w glebi; aktywne TYLKO gdy material dostepny) ───────
// Sciezki materialu: ENV LYNX_RDZEN_TLS_CA / LYNX_RDZEN_TLS_CERT /
// LYNX_RDZEN_TLS_KLUCZ, potem ustawienia (rdzenTlsCa / rdzenTlsCert /
// rdzenTlsKlucz), na koncu staly katalog aplikacji:
//   <app>/tls/{ca.crt, klient-lynx.crt, klient-lynx.klucz}
// W aplikacji spakowanej (asar) katalog tls/ jest wynoszony poza archiwum jako
// extraResources -> <resources>/tls; stad fallback na process.resourcesPath.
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

// DOMYSLNE_ADRESY: wss:// TYLKO jezeli material kryptograficzny jest dostepny
// przy starcie procesu; bez materialu pozostaje czysty ws:// (stan dotychczasowy).
const DOMYSLNE_ADRESY = materialTls(null)
  ? ['wss://10.66.0.1:8790', 'wss://127.0.0.1:8790']
  : ['ws://10.66.0.1:8790', 'ws://127.0.0.1:8790'];

class KlientRdzenia {
  /**
   * @param {() => object} pobierzUstawienia  synchroniczny odczyt ustawien
   * @param {(zdarzenie: object) => void} wyslijDoUI  przekazuje zdarzenie do powloki UI
   */
  constructor(pobierzUstawienia, wyslijDoUI) {
    this._pobierzUstawienia = pobierzUstawienia;
    this._wyslijDoUI = typeof wyslijDoUI === 'function' ? wyslijDoUI : () => {};
    /** @type {WebSocket|null} */ this._ws = null;
    this._stan = 'rozlaczony';
    this._backoff = MIN_BACKOFF_MS;
    this._proba = 0;
    this._timerReconnect = null;
    this._timerPing = null;
    this._recznieZamkniete = true;
    this._aktywnyAdres = null;
    this._powitanie = null;
  }

  // --- API publiczne ---------------------------------------------------------
  /** Rozpoczyna (lub restartuje) laczenie do rdzenia. */
  polacz() {
    this._recznieZamkniete = false;
    this._wyczyscTimery();
    this._zamknijSocket();
    this._backoff = MIN_BACKOFF_MS;
    this._proba = 0;
    this._otworz();
  }

  /** Rozlacza i wstrzymuje ponawianie (do czasu ponownego polacz()). */
  rozlacz() {
    this._recznieZamkniete = true;
    this._wyczyscTimery();
    this._zamknijSocket();
    this._ustawStan('rozlaczony');
  }

  /** Zleca bieg. Zwraca true, gdy ramka wyszla (rdzen online). */
  polecenie(tekst, katalog) {
    const ramka = { typ: 'polecenie', tekst: String(tekst == null ? '' : tekst) };
    if (typeof katalog === 'string' && katalog) ramka.katalog = katalog;
    return this._wyslijRamke(ramka);
  }

  stop() { return this._wyslijRamke({ typ: 'stop' }); }
  stan() { return this._wyslijRamke({ typ: 'stan' }); }
  historia() { return this._wyslijRamke({ typ: 'historia' }); }
  pamiec(akcja, nazwa) {
    const ramka = { typ: 'pamiec', akcja: String(akcja || 'lista') };
    if (nazwa) ramka.nazwa = String(nazwa);
    return this._wyslijRamke(ramka);
  }

  /** Biezacy stan polaczenia (dla nowo otwartego panelu). */
  stanBiezacy() {
    return { stan: this._stan, adres: this._aktywnyAdres, powitanie: this._powitanie };
  }

  // --- Cykl polaczenia -------------------------------------------------------
  _adresy() {
    const u = this._pobierzUstawienia() || {};
    const lista = [];
    for (const klucz of ['rdzenUrl', 'rdzenUrlZapasowy']) {
      const v = u[klucz];
      if (typeof v === 'string' && v.trim()) lista.push(v.trim());
    }
    const adresy = lista.length ? lista : DOMYSLNE_ADRESY.slice();
    // Migracja na mTLS: znane adresy rdzenia (rowniez utrwalone w ustawieniach
    // jako ws://) podnosimy do wss://, o ile material mTLS jest dostepny.
    if (materialTls(u)) {
      return adresy.map((a) =>
        (a === 'ws://10.66.0.1:8790' || a === 'ws://127.0.0.1:8790')
          ? a.replace(/^ws:\/\//, 'wss://') : a);
    }
    return adresy;
  }

  _otworz() {
    const adresy = this._adresy();
    const adres = adresy[this._proba % adresy.length];
    this._aktywnyAdres = adres;
    this._ustawStan('laczenie');

    let ws;
    if (/^wss:\/\//i.test(adres)) {
      // Kanal mTLS: biblioteka `ws` (opcje ca/cert/key), certyfikat klienta wymagany.
      const material = materialTls(this._pobierzUstawienia() || {});
      if (!material) {
        this._ustawStan('offline');
        this._wyslijDoUI({ typ: 'blad', kod: 'brak_materialu_tls',
          komunikat: 'Adres rdzenia to wss://, ale brak kompletu materialu mTLS '
            + '(ca.crt, klient-lynx.crt, klient-lynx.klucz w ' + KATALOG_TLS
            + ' albo sciezki LYNX_RDZEN_TLS_CA/CERT/KLUCZ).' });
        this._proba += 1;
        this._zaplanujReconnect();
        return;
      }
      let WsKlient;
      try { WsKlient = require('ws').WebSocket; }
      catch {
        this._ustawStan('offline');
        this._wyslijDoUI({ typ: 'blad', kod: 'brak_biblioteki_ws',
          komunikat: 'Brak biblioteki "ws" (npm install ws) wymaganej dla wss:// + mTLS.' });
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
      try {
        ws = new WebSocket(adres);
      } catch {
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

  _naOtwarcie() {
    const u = this._pobierzUstawienia() || {};
    const token = typeof u.rdzenToken === 'string' ? u.rdzenToken : '';
    this._wyslijRamke({ typ: 'uwierzytelnij', token });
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
      } else {
        this._ustawStan('offline');
      }
      this._wyslijDoUI(w);
      return;
    }
    if (w.typ === 'pong') return;         // wewnetrzne zdrowie polaczenia
    this._wyslijDoUI(w);                  // przyjeto/start/delta/wynik/blad/...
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
    // Kolejny adres w rotacji probujemy szybko; pelen cykl -> wykladniczy backoff.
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

  // --- Pomocnicze ------------------------------------------------------------
  _ustawStan(nowy) {
    if (this._stan === nowy) return;
    this._stan = nowy;
    console.log('[eadmin-rdzen] stan polaczenia:', nowy,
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

module.exports = { KlientRdzenia, DOMYSLNE_ADRESY };
