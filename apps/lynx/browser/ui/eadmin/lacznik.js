// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// =============================================================================
// Danaco Lynx - lacznik panelu E-Administratora z RDZENIEM danaco-eadmin-core
//
// FAZA B: rdzen to usluga WebSocket (model M1). Gniazdo WS zyje w PROCESIE
// GLOWNYM (sandbox + CSP nie pozwalaja na WS z renderera) - patrz
// app/eadmin-rdzen.js. Ten modul dziala w rendererze powloki UI i jest
// cienka warstwa nad mostem IPC `window.lynx.eadmin`:
//   * subskrybuje strumien zdarzen rdzenia i re-emituje je jako CustomEvent,
//   * utrzymuje stan polaczenia ('rozlaczony'|'laczenie'|'online'|'offline'),
//   * KOLEJKUJE polecenia zlecone offline i ponawia je po powrocie online (FIFO).
//
// Zdarzenia rdzenia (detail = pelny obiekt z protokolu):
//   powitanie / przyjeto / start / delta / myslenie / narzedzie / wynik / blad
// Zdarzenia lokalne:
//   'stan'  detail {stan, adres}            - zmiana stanu polaczenia
//   'kolejka' detail {rozmiar}              - zmiana rozmiaru kolejki offline
//   'wyslano-z-kolejki' detail {tekst, rozmiar}
//
// Most (parametr konstruktora) jest wstrzykiwalny - dzieki temu logike kolejki
// da sie testowac bez GUI na atrapie (patrz test/lacznik.test.mjs).
// =============================================================================

/** Domyslny most: API wystawione przez preload.js (tylko w rendererze). */
function domyslnyMost() {
  if (typeof window !== 'undefined' && window.lynx && window.lynx.eadmin) {
    return window.lynx.eadmin;
  }
  return null;
}

export class LacznikRdzen extends EventTarget {
  /**
   * @param {object} [most] most IPC do rdzenia (domyslnie window.lynx.eadmin)
   */
  constructor(most = domyslnyMost()) {
    super();
    this._most = most;
    this.stan = 'rozlaczony';
    /** @type {{tekst:string, katalog?:string}[]} kolejka poleczen offline */
    this.kolejka = [];
    this._oproznianie = false;
  }

  /** Podpina nasluch strumienia rdzenia i pobiera biezacy stan polaczenia. */
  async start() {
    if (!this._most) {
      this._ustawStan('offline');
      this._emituj('blad', { kod: 'brak_mostu',
        komunikat: 'Brak mostu do rdzenia (window.lynx.eadmin niedostepny).' });
      return;
    }
    this._most.naZdarzenie((zdarzenie) => this._obsluzZdarzenie(zdarzenie));
    try {
      const biezacy = await this._most.stanPolaczenia();
      if (biezacy && biezacy.stan) this._ustawStan(biezacy.stan, biezacy.adres);
    } catch { /* stan doslemy przez zdarzenia */ }
  }

  // --- API publiczne ---------------------------------------------------------
  /**
   * Zleca polecenie do rdzenia. Zwraca 'wyslano' albo 'w-kolejce'.
   * @param {string} tekst
   * @param {string} [katalog]
   */
  async wyslij(tekst, katalog) {
    const polecenie = { tekst: String(tekst), katalog };
    if (this.stan === 'online' && this._most) {
      const ok = await this._most.polecenie(polecenie.tekst, polecenie.katalog);
      if (ok) return 'wyslano';
    }
    this.kolejka.push(polecenie);
    this._emituj('kolejka', { rozmiar: this.kolejka.length });
    return 'w-kolejce';
  }

  /** Przerywa biezacy bieg (o ile online). */
  async stop() { return this._most ? this._most.stop() : false; }
  /** Prosi o stan sesji rdzenia. */
  async pobierzStan() { return this._most ? this._most.stan() : false; }
  /** Prosi o historie ostatnich biegow. */
  async pobierzHistorie() { return this._most ? this._most.historia() : false; }

  // --- Obsluga strumienia ----------------------------------------------------
  _obsluzZdarzenie(zdarzenie) {
    if (!zdarzenie || typeof zdarzenie.typ !== 'string') return;
    if (zdarzenie.typ === 'polaczenie') {
      this._ustawStan(zdarzenie.stan, zdarzenie.adres);
      return;
    }
    // Pozostale zdarzenia (powitanie/przyjeto/start/delta/wynik/blad/...) przekazujemy.
    this._emituj(zdarzenie.typ, zdarzenie);
  }

  async _oproznijKolejke() {
    if (this._oproznianie || this.stan !== 'online' || !this._most) return;
    this._oproznianie = true;
    try {
      while (this.kolejka.length > 0 && this.stan === 'online') {
        const nast = this.kolejka[0];
        const ok = await this._most.polecenie(nast.tekst, nast.katalog);
        if (!ok) break; // polaczenie znow padlo - reszta czeka
        this.kolejka.shift();
        this._emituj('wyslano-z-kolejki', { tekst: nast.tekst, rozmiar: this.kolejka.length });
      }
    } finally {
      this._oproznianie = false;
      this._emituj('kolejka', { rozmiar: this.kolejka.length });
    }
  }

  // --- Pomocnicze ------------------------------------------------------------
  _ustawStan(nowy, adres) {
    if (this.stan === nowy) return;
    this.stan = nowy;
    this._emituj('stan', { stan: nowy, adres: adres || null });
    if (nowy === 'online') this._oproznijKolejke();
  }

  _emituj(nazwa, dane) {
    this.dispatchEvent(new CustomEvent(nazwa, { detail: dane }));
  }
}

// Zgodnosc wsteczna nazwy (poprzednio LacznikEAdmin, transport HTTP do Hub).
export { LacznikRdzen as LacznikEAdmin };
