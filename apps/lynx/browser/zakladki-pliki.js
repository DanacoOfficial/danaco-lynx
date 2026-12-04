// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - wymiana zakladek z innymi przegladarkami.
// Chrome, Firefox i Edge eksportuja w formacie Netscape Bookmark File; ten sam
// plik przyjmuja z powrotem, wiec czytamy go i piszemy bez zadnych dodatkow.
'use strict';

const fs = require('node:fs');
const zakladki = require('./zakladki');

/** Wycina znaczniki HTML z tytulu i rozwija encje, ktore tam wystepuja. */
function _tytul(surowy) {
  return String(surowy || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function _naEncje(tekst) {
  return String(tekst || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Czyta plik Netscape i dodaje z niego zakladki; zwraca licznik. */
function importuj(sciezka) {
  let tresc = '';
  try {
    tresc = fs.readFileSync(sciezka, 'utf8');
  } catch (blad) {
    return { ok: false, blad: 'Nie da sie odczytac pliku: ' + blad.message };
  }
  if (!/<a\s/i.test(tresc)) {
    return { ok: false, blad: 'To nie jest plik zakladek (brak odsylaczy).' };
  }

  // Jeden przebieg po odsylaczach ORAZ naglowkach folderow (H3) w kolejnosci
  // wystapienia: nazwa ostatniego naglowka staje sie folderem kolejnych
  // zakladek, a </DL> wraca o poziom wyzej. Dotad struktura folderow z Chrome
  // ginela w plaskiej liscie (audyt 16.09.2026).
  const wzorzec = /<h3[^>]*>([\s\S]*?)<\/h3>|<a\s[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>|<\/dl>/gi;
  let dodane = 0;
  let pominiete = 0;
  const stos = [];
  let dopasowanie = wzorzec.exec(tresc);
  while (dopasowanie) {
    if (dopasowanie[1] !== undefined) {
      stos.push(_tytul(dopasowanie[1]));
    } else if (dopasowanie[2] !== undefined) {
      const url = dopasowanie[2];
      const folder = stos.length ? stos[stos.length - 1] : '';
      if (zakladki.dodaj(url, _tytul(dopasowanie[3]) || url, folder)) dodane += 1;
      else pominiete += 1;
    } else {
      stos.pop();
    }
    dopasowanie = wzorzec.exec(tresc);
  }
  return { ok: true, dodane, pominiete, folderow: zakladki.foldery().length };
}

/** Zapisuje wszystkie zakladki w formacie, ktory przyjmie kazda przegladarka. */
function eksportuj(sciezka) {
  const linie = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Zakladki Danaco Lynx</H1>',
    '<DL><p>',
  ];
  const pozycje = zakladki.lista();
  const wiersz = (z, wciecie) => {
    const stempel = Math.floor(new Date(z.czas || Date.now()).getTime() / 1000);
    return wciecie + '<DT><A HREF="' + _naEncje(z.url) + '" ADD_DATE="' + stempel + '">'
      + _naEncje(z.tytul) + '</A>';
  };
  // Najpierw wpisy bez folderu, potem kazdy folder jako <H3> z wlasna lista -
  // dokladnie tak, jak czytaja to Chrome, Firefox i Edge.
  for (const z of pozycje.filter((x) => !String(x.folder || '').trim())) {
    linie.push(wiersz(z, '    '));
  }
  for (const folder of zakladki.foldery()) {
    linie.push('    <DT><H3>' + _naEncje(folder) + '</H3>');
    linie.push('    <DL><p>');
    for (const z of pozycje.filter((x) => String(x.folder || '').trim() === folder)) {
      linie.push(wiersz(z, '        '));
    }
    linie.push('    </DL><p>');
  }
  linie.push('</DL><p>');
  try {
    fs.writeFileSync(sciezka, linie.join('\n') + '\n', 'utf8');
  } catch (blad) {
    return { ok: false, blad: blad.message };
  }
  return { ok: true, zapisane: pozycje.length, sciezka };
}

module.exports = { importuj, eksportuj };
