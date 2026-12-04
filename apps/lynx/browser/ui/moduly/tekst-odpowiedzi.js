// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - formatowanie odpowiedzi asystenta w panelu.
// BEZPIECZENSTWO: budujemy wylacznie wezly DOM przez createElement i
// textContent; nigdzie nie ma innerHTML, wiec tresc odpowiedzi nigdy nie
// staje sie znacznikami. Obslugujemy waski podzbior markdownu.

/** Dzieli linie na fragmenty tekstu, wyroznien i kodu w linii. */
function fragmenty(linia) {
  const wynik = [];
  const wzorzec = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let ostatni = 0;
  let trafienie;
  while ((trafienie = wzorzec.exec(linia)) !== null) {
    if (trafienie.index > ostatni) {
      wynik.push({ rodzaj: 'tekst', tresc: linia.slice(ostatni, trafienie.index) });
    }
    const kawalek = trafienie[0];
    if (kawalek.startsWith('**')) {
      wynik.push({ rodzaj: 'mocne', tresc: kawalek.slice(2, -2) });
    } else {
      wynik.push({ rodzaj: 'kod', tresc: kawalek.slice(1, -1) });
    }
    ostatni = trafienie.index + kawalek.length;
  }
  if (ostatni < linia.length) {
    wynik.push({ rodzaj: 'tekst', tresc: linia.slice(ostatni) });
  }
  return wynik;
}

/** Wstawia sformatowana linie do wezla docelowego. */
function wstawLinie(cel, linia) {
  for (const f of fragmenty(linia)) {
    if (f.rodzaj === 'mocne') {
      const w = document.createElement('strong');
      w.textContent = f.tresc;
      cel.appendChild(w);
    } else if (f.rodzaj === 'kod') {
      const w = document.createElement('code');
      w.textContent = f.tresc;
      cel.appendChild(w);
    } else {
      cel.appendChild(document.createTextNode(f.tresc));
    }
  }
}

/**
 * Zamienia tekst odpowiedzi na drzewo wezlow i wstawia je do podanego wezla
 * (jego dotychczasowa tresc jest zastepowana).
 * @param {HTMLElement} cel
 * @param {string} tekst
 */
export function sformatuj(cel, tekst) {
  cel.textContent = '';
  const linie = String(tekst || '').split('\n');
  let lista = null;
  let blokKodu = null;

  for (const linia of linie) {
    const przycieta = linia.trim();

    // Blok kodu ```...```
    if (przycieta.startsWith('```')) {
      if (blokKodu) { cel.appendChild(blokKodu); blokKodu = null; }
      else { blokKodu = document.createElement('pre'); blokKodu.className = 'blok-kodu'; }
      continue;
    }
    if (blokKodu) {
      blokKodu.appendChild(document.createTextNode(linia + '\n'));
      continue;
    }

    // Pozycja listy
    const pozycja = przycieta.match(/^([-*•]|\d+\.)\s+(.*)$/);
    if (pozycja) {
      if (!lista) {
        lista = document.createElement(/^\d/.test(pozycja[1]) ? 'ol' : 'ul');
        lista.className = 'lista-odpowiedzi';
        cel.appendChild(lista);
      }
      const li = document.createElement('li');
      wstawLinie(li, pozycja[2]);
      lista.appendChild(li);
      continue;
    }
    lista = null;

    if (!przycieta) continue;

    // Naglowek
    const naglowek = przycieta.match(/^(#{1,4})\s+(.*)$/);
    if (naglowek) {
      const w = document.createElement('strong');
      w.className = 'naglowek-odpowiedzi';
      wstawLinie(w, naglowek[2]);
      cel.appendChild(w);
      continue;
    }

    const akapit = document.createElement('p');
    akapit.className = 'akapit-odpowiedzi';
    wstawLinie(akapit, przycieta);
    cel.appendChild(akapit);
  }
  if (blokKodu) cel.appendChild(blokKodu);
}
