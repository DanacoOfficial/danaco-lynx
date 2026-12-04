// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - paleta polecen (Ctrl+K).
// Jedno pole na wszystko: polecenia powloki, adresy, zakladki, otwarte karty
// i pytanie do Danaco AI (Tab). Wpisy sa filtrowane rozmyto po nazwie i grupie.
import { pasuje } from './dopasowanie.js';

const el = (id) => document.getElementById(id);

export class Paleta {
  /**
   * @param {{polecenia: Array<{grupa:string, nazwa:string, akcja:Function}>,
   *          doAI: (tekst:string)=>void}} opcje
   */
  constructor(opcje) {
    this.polecenia = opcje.polecenia || [];
    this.doAI = opcje.doAI || (() => {});
    this.nakladka = el('nakladka-palety');
    this.pole = el('paleta-pole');
    this.lista = el('paleta-lista');
    this.wybrany = 0;
    this.pozycje = [];
    this.trybAI = false;

    this.pole.addEventListener('input', () => this.filtruj());
    this.pole.addEventListener('keydown', (zd) => this._klawisz(zd));
    this.nakladka.addEventListener('click', (zd) => {
      if (zd.target === this.nakladka) this.zamknij();
    });
  }

  otworz(tekstPoczatkowy) {
    this.trybAI = false;
    this.nakladka.classList.remove('ukryty');
    this.pole.value = tekstPoczatkowy || '';
    this.pole.placeholder = 'Polecenie lub adres';
    this.pole.focus();
    this.filtruj();
  }

  zamknij() {
    this.nakladka.classList.add('ukryty');
    this.pole.value = '';
    this.trybAI = false;
  }

  czyOtwarta() { return !this.nakladka.classList.contains('ukryty'); }

  /** Dostawca pozycji dynamicznych (otwarte karty, zakladki) — ustawiany z zewnatrz. */
  ustawDynamiczne(funkcja) { this._dynamiczne = funkcja; }

  filtruj() {
    // Zachowujemy pisownie wpisana przez uzytkownika - pozycja zapasowa otwiera
    // ja jako adres, a sciezka w URL jest wrazliwa na wielkosc liter.
    const fraza = this.pole.value.trim();
    const wszystkie = this.polecenia.concat(this._dynamiczne ? this._dynamiczne() : []);
    this.pozycje = fraza
      ? wszystkie.filter((p) => pasuje(p.nazwa + ' ' + p.grupa, fraza))
      : wszystkie;

    // Tekst, ktory nie pasuje do zadnego polecenia, mozna otworzyc jako adres
    // albo wyslac do Danaco AI - obie drogi jako jawne pozycje listy.
    if (fraza && this.pozycje.length === 0) {
      this.pozycje = [
        { grupa: 'otwórz', nazwa: fraza, akcja: () => window.lynx.nawiguj(fraza) },
        { grupa: 'Danaco AI', nazwa: 'Zapytaj: ' + fraza, akcja: () => this.doAI(fraza) },
      ];
    }
    this.wybrany = 0;
    this._rysuj();
  }

  _rysuj() {
    this.lista.textContent = '';
    this.pozycje.slice(0, 40).forEach((p, i) => {
      const wezel = document.createElement('li');
      wezel.setAttribute('role', 'option');
      if (i === this.wybrany) wezel.classList.add('wybrana');

      const grupa = document.createElement('span');
      grupa.className = 'grupa';
      grupa.textContent = p.grupa;
      wezel.appendChild(grupa);

      const nazwa = document.createElement('span');
      nazwa.textContent = p.nazwa;
      wezel.appendChild(nazwa);

      wezel.addEventListener('click', () => this._wykonaj(i));
      this.lista.appendChild(wezel);
    });
  }

  _klawisz(zd) {
    if (zd.key === 'Escape') { this.zamknij(); return; }
    if (zd.key === 'Tab') {
      zd.preventDefault();
      const tekst = this.pole.value.trim();
      if (tekst) { this.zamknij(); this.doAI(tekst); }
      return;
    }
    if (zd.key === 'ArrowDown') {
      zd.preventDefault();
      this.wybrany = Math.min(this.pozycje.length - 1, this.wybrany + 1);
      this._rysuj();
      return;
    }
    if (zd.key === 'ArrowUp') {
      zd.preventDefault();
      this.wybrany = Math.max(0, this.wybrany - 1);
      this._rysuj();
      return;
    }
    if (zd.key === 'Enter') {
      zd.preventDefault();
      this._wykonaj(this.wybrany);
    }
  }

  _wykonaj(indeks) {
    const pozycja = this.pozycje[indeks];
    if (!pozycja) return;
    this.zamknij();
    // Blad polecenia nie moze wywrocic palety; pozycja po prostu nic nie robi.
    try { pozycja.akcja(); } catch { /* polecenie nieudane */ }
  }
}
