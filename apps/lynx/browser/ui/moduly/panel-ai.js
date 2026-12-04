// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - panel Danaco AI: cztery tory kont, kazdy z wlasnym watkiem.
// Panel pokazuje jeden tor naraz, ale odbiera strumienie wszystkich -
// przelaczenie zakladki pokazuje bieg, ktory szedl niewidoczny.
// Gniazdo WebSocket zyje w procesie glownym (ai-rdzen.js).

import { pokaz as powiadom } from './powiadomienia.js';
import { sformatuj } from './tekst-odpowiedzi.js';

const el = (id) => document.getElementById(id);

/** Narzedzia kontekstu: przycisk -> polecenie i rodzaj kontekstu strony. */
const NARZEDZIA = {
  streszcz: {
    kontekst: 'strona',
    polecenie: 'Streść tę stronę w punktach: teza główna, najważniejsze fakty '
      + 'i wnioski. Zwięźle, po polsku.',
  },
  wyjasnij: {
    kontekst: 'zaznaczenie',
    polecenie: 'Wyjaśnij zaznaczony fragment prostym językiem. Jeśli zawiera '
      + 'terminy fachowe albo prawne, rozwiń je.',
  },
  przetlumacz: {
    kontekst: 'strona',
    polecenie: 'Przetłumacz treść tej strony na polski. Zachowaj podział na '
      + 'akapity i nagłówki.',
  },
  tabela: {
    kontekst: 'strona',
    polecenie: 'Wyciągnij dane z tej strony do tabeli. Sam dobierz kolumny do '
      + 'treści. Jeśli danych tabelarycznych nie ma, napisz to wprost.',
  },
  ryzyka: {
    kontekst: 'strona',
    polecenie: 'Oceń treść tej strony pod kątem ryzyk prawnych i formalnych: '
      + 'zobowiązania, terminy, kary, klauzule niedozwolone. Nie podawaj '
      + 'sygnatur ani przepisów, których nie ma w treści.',
  },
  pytanie: { kontekst: 'strona', polecenie: null },
};

/** Opis narzedzi kontekstu strony pokazywany w pustym watku. */
const WPROWADZENIE = [
  ['Streszcz', 'teza, fakty i wnioski otwartej strony w punktach'],
  ['Wyjaśnij', 'zaznaczony fragment prostym językiem, z rozwinięciem terminów'],
  ['Tłumacz', 'treść strony na polski, z zachowaniem akapitów'],
  ['Tabela', 'dane ze strony w kolumnach dobranych do treści'],
  ['Ryzyka', 'zobowiązania, terminy, kary i klauzule niedozwolone'],
  ['Pytanie', 'własne polecenie do treści strony'],
];

export class PanelAI {
  constructor() {
    this.torBiezacy = 'core';
    /** Opis torow z serwera: [{id, etykieta, email, zalogowany}]. */
    this.tory = [];
    /** Watki rozmowy: tor -> [{rola, tekst, czas, blad}]. */
    this.watki = new Map();
    /** Aktywne bable strumienia: id_biegu -> {tor, tekst}. */
    this.biegi = new Map();
    /** Tory z trwajacym biegiem. */
    this.pracujace = new Set();
    /** Tory, ktorych konto zglosilo wyczerpany limit subskrypcji. */
    this.wyczerpane = new Set();
    /** @type {Map<string, {tekst:string, kontekst:object|null}>} */
    this.ostatniePolecenie = new Map();
    this.dolaczajKontekst = false;

    this.wezly = {
      konta: el('ai-konta'),
      stan: el('ai-stan'),
      model: el('ai-model'),
      historia: el('ai-historia'),
      pole: el('ai-pole'),
      bieg: el('ai-bieg'),
      biegOpis: el('ai-bieg-opis'),
      narzedzia: el('ai-narzedzia'),
      kontekst: el('ai-kontekst'),
    };
  }

  // Uruchomienie
  async start() {
    this._podepnijFormanty();
    window.lynx.ai.naZdarzenie((zd) => this._naZdarzenie(zd));
    const stan = await window.lynx.ai.stanPolaczenia();
    this._ustawStan(stan.stan);
    if (Array.isArray(stan.tory) && stan.tory.length) this._ustawTory(stan.tory);
    const ustawienia = await window.lynx.pobierzUstawienia();
    this.torBiezacy = ustawienia.torDomyslny || 'core';
    this.dolaczajKontekst = Boolean(ustawienia.aiKontekstDomyslnie);
    this.wezly.kontekst.setAttribute('aria-pressed', String(this.dolaczajKontekst));
    this._odswiezTory();
    this._odswiezWprowadzenie();
    // Po przeladowaniu powloki polaczenie juz stoi i ramka `powitanie` nie
    // przyjdzie ponownie - watek trzeba doczytac tutaj.
    if (stan.stan === 'online') this._doczytajWatek(this.torBiezacy);
  }

  _podepnijFormanty() {
    el('ai-wyslij').addEventListener('click', () => this.wyslij());
    this.wezly.pole.addEventListener('keydown', (zd) => {
      if (zd.key === 'Enter' && !zd.shiftKey) { zd.preventDefault(); this.wyslij(); }
    });
    el('ai-stop').addEventListener('click', () => window.lynx.ai.stop(this.torBiezacy));
    el('ai-nowa-rozmowa').addEventListener('click', () => this.nowaRozmowa());
    const doNotatki = el('ai-do-notatki');
    if (doNotatki) doNotatki.addEventListener('click', () => this.zapiszJakoNotatke());
    this.wezly.kontekst.addEventListener('click', () => {
      this.dolaczajKontekst = !this.dolaczajKontekst;
      this.wezly.kontekst.setAttribute('aria-pressed', String(this.dolaczajKontekst));
    });
    for (const przycisk of this.wezly.narzedzia.querySelectorAll('button[data-narzedzie]')) {
      przycisk.addEventListener('click', () => this.narzedzie(przycisk.dataset.narzedzie));
    }
  }

  // Tory kont
  _ustawTory(tory) {
    this.tory = tory;
    // Rdzen zna stan limitu z wlasnych biegow. Bez przejecia go tutaj powloka
    // po restarcie pokazywala wyczerpane konto jako gotowe i dowiadywala sie
    // o stanie dopiero po zmarnowanym poleceniu.
    for (const tor of tory) {
      if (tor.limit_wyczerpany) this.wyczerpane.add(tor.id);
      else this.wyczerpane.delete(tor.id);
    }
    const pojemnik = this.wezly.konta;
    pojemnik.textContent = '';
    for (const tor of tory) {
      const przycisk = document.createElement('button');
      przycisk.className = 'konto-tor';
      przycisk.setAttribute('role', 'tab');
      przycisk.dataset.tor = tor.id;
      przycisk.title = (tor.email || tor.opis || tor.etykieta)
        + (tor.zalogowany ? '' : ' — konto niezalogowane');

      const kropka = document.createElement('span');
      kropka.className = 'kropka';
      przycisk.appendChild(kropka);

      const etykieta = document.createElement('span');
      etykieta.className = 'etykieta';
      etykieta.textContent = tor.etykieta;
      przycisk.appendChild(etykieta);

      przycisk.addEventListener('click', () => this.przelaczTor(tor.id));
      przycisk.addEventListener('keydown', (zd) => this._klawiszTorow(zd));
      pojemnik.appendChild(przycisk);
    }
    this._odswiezTory();
  }

  _odswiezTory() {
    for (const przycisk of this.wezly.konta.querySelectorAll('.konto-tor')) {
      const ident = przycisk.dataset.tor;
      const tor = this.tory.find((t) => t.id === ident);
      const wyczerpany = this.wyczerpane.has(ident);
      const sprawny = Boolean(tor && tor.zalogowany) && !wyczerpany;
      const biezacy = ident === this.torBiezacy;
      przycisk.classList.toggle('aktywny', biezacy);
      // Sama klasa nie mowi czytnikowi ekranu, ktory tor jest wybrany.
      przycisk.setAttribute('aria-selected', String(biezacy));
      // Wzorzec tablist: w kolejnosci Tab stoi wylacznie tor wybrany, miedzy
      // torami chodzi sie strzalkami. Inaczej Tab przechodzi przez cztery
      // zakladki, zanim dojdzie do watku.
      przycisk.tabIndex = biezacy ? 0 : -1;
      przycisk.classList.toggle('pracuje', this.pracujace.has(ident));
      przycisk.classList.toggle('online', sprawny && !this.pracujace.has(ident));
      przycisk.classList.toggle('blad', !sprawny);
      if (wyczerpany) przycisk.title = (tor && tor.email ? tor.email + ' — ' : '')
        + 'konto wyczerpało limit subskrypcji';
    }
    const tor = this.tory.find((t) => t.id === this.torBiezacy);
    this.wezly.model.textContent = tor ? (tor.email || tor.opis || '') : '';
    this.wezly.bieg.classList.toggle('ukryty', !this.pracujace.has(this.torBiezacy));
  }

  /** Strzalki chodza po torach, Home i End skacza na skraj. */
  _klawiszTorow(zdarzenie) {
    const KROK = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const guziki = [...this.wezly.konta.querySelectorAll('.konto-tor')];
    const i = guziki.indexOf(zdarzenie.currentTarget);
    if (i < 0 || !guziki.length) return;

    let cel = null;
    if (zdarzenie.key in KROK) {
      cel = guziki[(i + KROK[zdarzenie.key] + guziki.length) % guziki.length];
    } else if (zdarzenie.key === 'Home') {
      cel = guziki[0];
    } else if (zdarzenie.key === 'End') {
      cel = guziki[guziki.length - 1];
    }
    if (!cel) return;

    zdarzenie.preventDefault();
    this.przelaczTor(cel.dataset.tor);
    cel.focus();
  }

  przelaczTor(ident) {
    if (ident === this.torBiezacy) return;
    this.torBiezacy = ident;
    this._przerysujWatek();
    this._odswiezTory();
    this._doczytajWatek(ident);
    window.lynx.zapiszUstawienia({ torDomyslny: ident });
  }

  /**
   * Prosi rdzen o historie toru, gdy panel jej jeszcze nie ma. Rozmowa zyje
   * po stronie rdzenia i przezywa zamkniecie panelu oraz restart przegladarki -
   * bez tego operator po ponownym otwarciu widzialby pusty watek.
   */
  _doczytajWatek(tor) {
    if (this._watek(tor).some((w) => w.rola !== 'systemowa')) return;
    window.lynx.ai.historia(tor);
  }

  // Watki rozmowy
  _watek(tor) {
    if (!this.watki.has(tor)) this.watki.set(tor, []);
    return this.watki.get(tor);
  }

  _dopisz(tor, wpis) {
    this._watek(tor).push(wpis);
    if (tor === this.torBiezacy) {
      this._dorysuj(wpis);
      this._odswiezWprowadzenie();
    }
    return wpis;
  }

  _systemowa(tekst, tor) {
    this._dopisz(tor || this.torBiezacy,
      { rola: 'systemowa', tekst, czas: Date.now() });
  }

  _przerysujWatek() {
    this.wezly.historia.textContent = '';
    for (const wpis of this._watek(this.torBiezacy)) this._dorysuj(wpis);
    this._odswiezWprowadzenie();
  }

  /**
   * Wprowadzenie w pustym watku. Panel bez rozmowy pokazywal jeden wiersz
   * komunikatu na calej wysokosci, wiec Operator nie wiedzial, co panel potrafi
   * ani czym rozni sie tor od toru.
   */
  _odswiezWprowadzenie() {
    const stare = this.wezly.historia.querySelector('.ai-wprowadzenie');
    const pusty = !this._watek(this.torBiezacy).some((w) => w.rola !== 'systemowa');
    if (!pusty) { if (stare) stare.remove(); return; }
    if (stare) return;

    const blok = document.createElement('div');
    blok.className = 'ai-wprowadzenie';

    const tor = this.tory.find((t) => t.id === this.torBiezacy);
    const naglowek = document.createElement('p');
    naglowek.className = 'wprowadzenie-naglowek';
    naglowek.textContent = tor
      ? 'Tor ' + tor.etykieta + ' — osobna rozmowa na osobnym koncie.'
      : 'Osobna rozmowa na każdym z czterech kont.';
    blok.appendChild(naglowek);

    const lista = document.createElement('ul');
    lista.className = 'wprowadzenie-lista';
    for (const [nazwa, opis] of WPROWADZENIE) {
      const pozycja = document.createElement('li');
      const klucz = document.createElement('span');
      klucz.className = 'nazwa';
      klucz.textContent = nazwa;
      const wartosc = document.createElement('span');
      wartosc.className = 'opis';
      wartosc.textContent = opis;
      pozycja.append(klucz, wartosc);
      lista.appendChild(pozycja);
    }
    blok.appendChild(lista);

    const stopka = document.createElement('p');
    stopka.className = 'wprowadzenie-stopka';
    stopka.textContent = 'Treść otwartej strony trafia do modelu wyłącznie '
      + 'na jawne polecenie — przyciskiem narzędzia albo przełącznikiem kontekstu.';
    blok.appendChild(stopka);

    this.wezly.historia.appendChild(blok);
  }

  _dorysuj(wpis) {
    const klasy = {
      operator: 'od-uzytkownika',
      asystent: 'od-rdzenia',
      systemowa: 'systemowa',
      blad: 'blad',
    };
    const wezel = document.createElement('div');
    wezel.className = 'wiadomosc ' + (klasy[wpis.rola] || 'systemowa');
    if (wpis.wKolejce) wezel.classList.add('w-kolejce');

    const tresc = document.createElement('span');
    tresc.className = 'tresc';
    if (wpis.rola === 'asystent') sformatuj(tresc, wpis.tekst);
    else tresc.textContent = wpis.tekst;
    wezel.appendChild(tresc);

    if (wpis.rola === 'asystent') {
      const kopiuj = document.createElement('button');
      kopiuj.className = 'kopiuj-odpowiedz';
      kopiuj.type = 'button';
      kopiuj.textContent = 'Kopiuj';
      kopiuj.title = 'Kopiuj odpowiedź do schowka';
      kopiuj.addEventListener('click', async () => {
        // Tekst bierzemy z wpisu, nie z DOM: sformatowany wezel gubi znaki
        // konca linii, a operator kopiuje po to, zeby wkleic gdzie indziej.
        const ok = await window.lynx.kopiujTekst(wpis.tekst || '');
        kopiuj.textContent = ok ? 'Skopiowano' : 'Nie udało się';
        setTimeout(() => { kopiuj.textContent = 'Kopiuj'; }, 1500);
      });
      wezel.appendChild(kopiuj);

      // Odpowiedz warta zachowania idzie do notatnika razem z adresem strony,
      // z ktorej powstala - inaczej zostaje tylko w watku panelu.
      const doNotatek = document.createElement('button');
      doNotatek.className = 'kopiuj-odpowiedz';
      doNotatek.type = 'button';
      doNotatek.textContent = 'Do notatek';
      doNotatek.title = 'Zapisz odpowiedź jako notatkę';
      doNotatek.addEventListener('click', async () => {
        const wynik = await window.lynx.notatki.dodaj({
          tytul: 'Danaco AI — ' + new Date().toLocaleString('pl-PL'),
          tresc: wpis.tekst || '',
          etykiety: ['ai'],
          // Adres biezacej karty: pole adresu powloki jest jego wiernym odbiciem.
          url: (document.getElementById('pole-adresu') || {}).value || '',
        });
        doNotatek.textContent = wynik && wynik.id ? 'Zapisano' : 'Nie udało się';
        setTimeout(() => { doNotatek.textContent = 'Do notatek'; }, 1500);
      });
      wezel.appendChild(doNotatek);
    }

    if (wpis.rola !== 'systemowa') {
      const czas = document.createElement('span');
      czas.className = 'czas';
      czas.textContent = new Date(wpis.czas || Date.now()).toLocaleTimeString('pl-PL');
      wezel.appendChild(czas);
    }
    this.wezly.historia.appendChild(wezel);
    this.wezly.historia.scrollTop = this.wezly.historia.scrollHeight;
    wpis._wezel = tresc;
    return tresc;
  }

  // Wysylanie
  async wyslij(tekstJawny, kontekst) {
    const tekst = (tekstJawny != null ? tekstJawny : this.wezly.pole.value).trim();
    if (!tekst) return;
    if (tekstJawny == null) this.wezly.pole.value = '';

    let doWyslania = kontekst;
    if (!doWyslania && this.dolaczajKontekst) {
      const wynik = await window.lynx.ai.kontekstStrony('strona');
      if (wynik.ok) doWyslania = wynik;
    }

    const wpis = this._dopisz(this.torBiezacy,
      { rola: 'operator', tekst, czas: Date.now() });
    // Ostatnie polecenie toru: przy wyczerpanym limicie powtarzamy je na
    // wolnym torze, zeby operator nie przepisywal go recznie.
    this.ostatniePolecenie.set(this.torBiezacy, { tekst, kontekst: doWyslania || null });
    const stan = await window.lynx.ai.polecenie(tekst, {
      tor: this.torBiezacy,
      kontekst: doWyslania
        ? { url: doWyslania.url, tytul: doWyslania.tytul, tekst: doWyslania.tekst }
        : undefined,
    });
    if (stan === 'w-kolejce') {
      wpis.wKolejce = true;
      if (wpis._wezel && wpis._wezel.parentNode) wpis._wezel.parentNode.classList.add('w-kolejce');
      powiadom('Brak połączenia z rdzeniem AI — polecenie czeka w kolejce.');
    } else if (stan === 'brak-klienta') {
      this._dopisz(this.torBiezacy,
        { rola: 'blad', tekst: 'Klient rdzenia AI nie wystartował.', czas: Date.now() });
    }
  }

  /** Narzedzie kontekstu strony: pobiera tresc i wysyla gotowe polecenie. */
  async narzedzie(nazwa) {
    const opis = NARZEDZIA[nazwa];
    if (!opis) return;
    const kontekst = await window.lynx.ai.kontekstStrony(opis.kontekst);
    if (!kontekst.ok) { powiadom(kontekst.blad, 'blad'); return; }

    if (!opis.polecenie) {
      // Tryb pytania: kontekst zostaje dolaczony, tresc pisze operator.
      this.dolaczajKontekst = true;
      this.wezly.kontekst.setAttribute('aria-pressed', 'true');
      this.wezly.pole.focus();
      this._systemowa('Treść strony „' + (kontekst.tytul || kontekst.url)
        + '" zostanie dołączona do następnego polecenia.');
      return;
    }
    await this.wyslij(opis.polecenie, kontekst);
  }

  /**
   * Rozmowa jako notatka: to, co model wypracowal, zostaje w notatniku razem
   * z resztą materiału sprawy, zamiast ginąć przy „Nowej rozmowie".
   */
  async zapiszJakoNotatke() {
    const watek = this._watek(this.torBiezacy)
      .filter((w) => w.rola === 'operator' || w.rola === 'asystent');
    if (!watek.length) {
      this._systemowa('Pusta rozmowa - nie ma czego zapisać.');
      return;
    }
    const nazwa = { operator: 'Operator', asystent: 'Danaco AI' };
    const tresc = watek
      .map((w) => (nazwa[w.rola] || w.rola) + ': ' + String(w.tekst || '').trim())
      .join('\n\n');
    const pierwsze = String(watek[0].tekst || '').replace(/\s+/g, ' ').trim();
    const wynik = await window.lynx.notatki.dodaj({
      tytul: 'Danaco AI: ' + (pierwsze.slice(0, 60) || 'rozmowa'),
      tresc,
      etykiety: ['danaco-ai', this.torBiezacy],
    });
    this._systemowa(wynik && wynik.id
      ? 'Rozmowa zapisana w notatniku (' + watek.length + ' wypowiedzi).'
      : 'Nie udało się zapisać rozmowy w notatniku.');
  }

  nowaRozmowa() {
    window.lynx.ai.nowaRozmowa(this.torBiezacy);
    this.watki.set(this.torBiezacy, []);
    this._przerysujWatek();
    this._systemowa('Nowa rozmowa w torze ' + this.torBiezacy + '.');
  }

  // Strumien zdarzen z rdzenia
  _naZdarzenie(zd) {
    if (!zd || typeof zd.typ !== 'string') return;
    const tor = zd.tor || this.torBiezacy;

    switch (zd.typ) {
      case 'polaczenie':
        this._ustawStan(zd.stan);
        // Rdzen ponawia polaczenie w kolko, wiec bez tego warunku panel
        // zasypywalo dziesiatkami tych samych zdan (zgloszenie 17.09.2026).
        if (zd.stan !== this.stanZgloszony) {
          this.stanZgloszony = zd.stan;
          if (zd.stan === 'offline') {
            this._systemowa('Brak połączenia z rdzeniem AI — polecenia trafiają do kolejki.');
          } else if (zd.stan === 'online') {
            this._systemowa('Połączono z rdzeniem Danaco AI.');
          }
        }
        break;

      case 'powitanie':
        if (zd.ok && Array.isArray(zd.tory)) {
          this._ustawTory(zd.tory);
          this._doczytajWatek(this.torBiezacy);
        }
        else if (!zd.ok) this._dopisz(this.torBiezacy,
          { rola: 'blad', tekst: 'Rdzeń odrzucił token dostępu.', czas: Date.now() });
        break;

      case 'konta':
        if (Array.isArray(zd.tory)) this._ustawTory(zd.tory);
        break;

      case 'start':
        this.pracujace.add(tor);
        this.biegi.set(zd.id_biegu, { tor, wpis: null });
        this.wezly.biegOpis.textContent = 'Bieg w torze ' + tor
          + (zd.kontekst ? ' (z treścią strony)' : '') + '…';
        this._odswiezTory();
        break;

      case 'delta': {
        const bieg = this.biegi.get(zd.id_biegu);
        if (!bieg) break;
        if (!bieg.wpis) {
          bieg.wpis = this._dopisz(bieg.tor, { rola: 'asystent', tekst: '', czas: Date.now() });
        }
        bieg.wpis.tekst += zd.tekst || '';
        if (bieg.wpis._wezel) {
          sformatuj(bieg.wpis._wezel, bieg.wpis.tekst);
          this.wezly.historia.scrollTop = this.wezly.historia.scrollHeight;
        }
        break;
      }

      case 'narzedzie':
        this._systemowa('Narzędzie: ' + (zd.nazwa || '?'), tor);
        break;

      case 'wynik': {
        const bieg = this.biegi.get(zd.id_biegu);
        this.biegi.delete(zd.id_biegu);
        this.pracujace.delete(tor);
        if (bieg && bieg.wpis && !bieg.wpis.tekst && zd.tekst) {
          bieg.wpis.tekst = zd.tekst;
          if (bieg.wpis._wezel) sformatuj(bieg.wpis._wezel, zd.tekst);
        } else if (!bieg && zd.tekst) {
          this._dopisz(tor, { rola: 'asystent', tekst: zd.tekst, czas: Date.now() });
        }
        this.wyczerpane.delete(tor); // udany bieg zdejmuje oznaczenie limitu
        if (typeof zd.czas_s === 'number') {
          this._systemowa('Bieg zakończony w ' + zd.czas_s.toFixed(1) + ' s.', tor);
        }
        this._odswiezTory();
        break;
      }

      case 'blad': {
        const bieg = this.biegi.get(zd.id_biegu);
        this.biegi.delete(zd.id_biegu);
        this.pracujace.delete(tor);
        if (zd.kod === 'limit_konta') {
          this.wyczerpane.add(tor);
          // Komunikat o limicie splynal juz jako delta - usuwamy go z watku,
          // zeby nie stal w miejscu odpowiedzi na polecenie operatora. Bieg w
          // tle nie ma wezla DOM, wiec wpis kasujemy niezaleznie od niego -
          // inaczej wracal przy przelaczeniu na ten tor.
          if (bieg && bieg.wpis) {
            const wezel = bieg.wpis._wezel;
            const bable = wezel && wezel.parentNode;
            if (bable && bable.parentNode) bable.parentNode.removeChild(bable);
            const watek = this._watek(tor);
            const i = watek.indexOf(bieg.wpis);
            if (i >= 0) watek.splice(i, 1);
          }
          // Cztery tory istnieja wlasnie po to, zeby wyczerpany limit nie
          // zatrzymywal pracy: przechodzimy na pierwszy wolny tor sami i
          // mowimy o tym wprost (audyt 16.09.2026).
          const wolny = (this.tory || []).find((t) => t.id !== tor
            && !this.wyczerpane.has(t.id) && t.zalogowany !== false);
          this._dopisz(tor, {
            rola: 'blad',
            tekst: wolny
              ? 'To konto wyczerpało limit subskrypcji. Przełączam tor na „'
                + (wolny.etykieta || wolny.id) + '".'
              : 'To konto wyczerpało limit subskrypcji, a pozostałe tory też są '
                + 'wyczerpane albo niezalogowane.',
            czas: Date.now(),
          });
          this._odswiezTory();
          if (wolny) {
            this.przelaczTor(wolny.id);
            // Polecenie, ktore padlo na limicie, powtarzamy na nowym torze -
            // operator nie musi go przepisywac.
            const poprzednie = this.ostatniePolecenie.get(tor);
            if (poprzednie && poprzednie.tekst) {
              this.wyslij(poprzednie.tekst, poprzednie.kontekst || undefined);
            }
          }
          break;
        }
        this._dopisz(tor, {
          rola: 'blad',
          tekst: 'Błąd [' + (zd.kod || '?') + ']: ' + (zd.komunikat || ''),
          czas: Date.now(),
        });
        this._odswiezTory();
        break;
      }

      case 'wyslano-z-kolejki':
        this._systemowa('Wysłano z kolejki: „' + zd.tekst + '"', tor);
        break;

      case 'historia': {
        const pozycje = Array.isArray(zd.pozycje) ? zd.pozycje : [];
        if (!pozycje.length) break;
        // Wstawiamy tylko wtedy, gdy watek jest wciaz pusty - w miedzyczasie
        // operator mogl juz cos napisac i nie chcemy dublowac wiadomosci.
        const watek = this._watek(tor);
        if (watek.some((w) => w.rola !== 'systemowa')) break;
        for (const w of pozycje) {
          watek.push({ rola: w.rola === 'operator' ? 'operator' : 'asystent',
            tekst: w.tekst || '', czas: (w.czas || 0) * 1000 });
        }
        if (tor === this.torBiezacy) this._przerysujWatek();
        break;
      }

      case 'stop':
        // Rdzen potwierdza samo przyjecie zadania; koniec biegu przyjdzie
        // osobna ramka bledu z kodem `przerwany`.
        if (!zd.przyjeto) this._systemowa('Nie było czego przerywać.', tor);
        break;

      case 'stan':
        if (zd.model) this.wezly.model.textContent = zd.model;
        break;

      default:
        break;
    }
  }

  _ustawStan(stan) {
    const etykiety = {
      online: 'online', offline: 'offline',
      laczenie: 'łączenie…', rozlaczony: 'rozłączony',
    };
    // Pierwsza proba to "laczenie…"; kolejne juz nie - inaczej panel wisial
    // na tym napisie bez konca, choc rdzen byl nieosiagalny (zgloszenie
    // 17.09.2026). Po trzech nieudanych probach mowimy, czego brakuje.
    if (stan === 'laczenie') {
      this.probyPolaczenia = (this.probyPolaczenia || 0) + 1;
      if (this.probyPolaczenia > 1) {
        this.wezly.stan.textContent = 'ponawianie…';
        this.wezly.stan.className = 'stan-offline';
        if (this.probyPolaczenia === 3 && !this.zgloszonaPrzyczyna) {
          this.zgloszonaPrzyczyna = true;
          this._podpowiedzOfflajn();
        }
        return;
      }
    } else if (stan === 'online') {
      this.probyPolaczenia = 0;
      this.zgloszonaPrzyczyna = false;
    }
    this.wezly.stan.textContent = etykiety[stan] || stan;
    this.wezly.stan.className = 'stan-' + stan;
  }

  /** Mowi, czego brakuje, gdy rdzen nie odpowiada mimo kolejnych prob. */
  async _podpowiedzOfflajn() {
    let adres = '';
    try {
      const u = await window.lynx.pobierzUstawienia();
      adres = u.aiUrl || '';
    } catch { /* ustawienia niedostepne - zostaje sam opis */ }
    this._systemowa('Rdzeń Danaco AI nie odpowiada' + (adres ? ' pod ' + adres : '')
      + '. Sprawdź tunel WireGuard albo adres rdzenia w lynx://ustawienia — '
      + 'polecenia czekają w kolejce i pójdą po połączeniu.');
  }
}
