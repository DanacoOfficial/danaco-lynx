// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - czytnik: wyciag tresci artykulu. Ten sam wyciag zasila
// lynx://czytnik i panel AI, wiec do modelu nie idzie surowy HTML.

'use strict';

/** Limit znakow przekazywanych dalej - chroni przed przeslaniem calego portalu. */
const LIMIT_ZNAKOW = 120000;

/** Skrypt w kontekscie strony: najgestszy tekstowo kontener na czysty tekst. */
const SKRYPT_WYCIAGU = `(() => {
  const usun = ['script','style','noscript','iframe','svg','form','nav','aside','footer','header'];
  const kandydaci = [];
  const dodaj = (wezel, waga) => { if (wezel) kandydaci.push({ wezel, waga }); };

  dodaj(document.querySelector('article'), 3);
  dodaj(document.querySelector('main'), 2);
  dodaj(document.querySelector('[role="main"]'), 2);
  for (const div of document.querySelectorAll('div,section')) {
    const akapity = div.querySelectorAll('p').length;
    if (akapity >= 4) dodaj(div, 1 + akapity / 100);
  }
  dodaj(document.body, 0.1);

  kandydaci.sort((a, b) => {
    const dlA = (a.wezel.innerText || '').length * a.waga;
    const dlB = (b.wezel.innerText || '').length * b.waga;
    return dlB - dlA;
  });
  const zrodlo = kandydaci.length ? kandydaci[0].wezel : document.body;
  const kopia = zrodlo.cloneNode(true);
  for (const selektor of usun) {
    for (const w of kopia.querySelectorAll(selektor)) w.remove();
  }

  const bloki = [];
  for (const w of kopia.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre')) {
    const tekst = (w.innerText || '').trim();
    if (!tekst) continue;
    bloki.push({ znacznik: w.tagName.toLowerCase(), tekst });
  }

  const meta = (nazwa) => {
    const w = document.querySelector('meta[name="' + nazwa + '"],meta[property="' + nazwa + '"]');
    return w ? (w.getAttribute('content') || '').trim() : '';
  };

  return {
    tytul: document.title || '',
    autor: meta('author') || meta('article:author'),
    opis: meta('description') || meta('og:description'),
    data: meta('article:published_time') || meta('date'),
    jezyk: document.documentElement.lang || '',
    bloki,
    tekst: bloki.map((b) => b.tekst).join('\\n\\n'),
  };
})()`;

/** Ostatni wyciag - odbierany przez strone lynx://czytnik po jej otwarciu. */
let ostatni = null;

/** Wyciaga tresc z podanego webContents. */
async function wyciagnij(wc) {
  if (!wc || wc.isDestroyed()) return { ok: false, blad: 'Brak aktywnej strony.' };
  const url = wc.getURL();
  if (!/^https?:/i.test(url)) {
    return { ok: false, blad: 'Tryb czytnika dziala tylko na stronach http(s).' };
  }
  try {
    const wynik = await wc.executeJavaScript(SKRYPT_WYCIAGU, true);
    if (!wynik || !Array.isArray(wynik.bloki) || wynik.bloki.length === 0) {
      return { ok: false, blad: 'Na tej stronie nie znaleziono tresci artykulu.' };
    }
    ostatni = {
      ok: true,
      url,
      tytul: wynik.tytul,
      autor: wynik.autor,
      opis: wynik.opis,
      data: wynik.data,
      jezyk: wynik.jezyk,
      bloki: wynik.bloki,
      tekst: String(wynik.tekst || '').slice(0, LIMIT_ZNAKOW),
      liczbaSlow: String(wynik.tekst || '').split(/\s+/).filter(Boolean).length,
    };
    return ostatni;
  } catch (blad) {
    return { ok: false, blad: blad.message };
  }
}

/** Zwraca ostatni wyciag (dla strony lynx://czytnik). */
function ostatniWyciag() { return ostatni; }

/** Zaznaczony tekst na stronie - kontekst dla narzedzi Danaco AI. */
async function zaznaczenie(wc) {
  if (!wc || wc.isDestroyed()) return '';
  try {
    const tekst = await wc.executeJavaScript('String(window.getSelection())', true);
    return String(tekst || '').slice(0, 20000);
  } catch { return ''; }
}

module.exports = { wyciagnij, ostatniWyciag, zaznaczenie, LIMIT_ZNAKOW };
