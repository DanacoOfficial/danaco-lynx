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

  const wzorzec = /<a\s[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let dodane = 0;
  let pominiete = 0;
  let dopasowanie = wzorzec.exec(tresc);
  while (dopasowanie) {
    const url = dopasowanie[1];
    if (zakladki.dodaj(url, _tytul(dopasowanie[2]) || url)) dodane += 1;
    else pominiete += 1;
    dopasowanie = wzorzec.exec(tresc);
  }
  return { ok: true, dodane, pominiete };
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
  for (const z of pozycje) {
    const stempel = Math.floor(new Date(z.czas || Date.now()).getTime() / 1000);
    linie.push('    <DT><A HREF="' + _naEncje(z.url) + '" ADD_DATE="' + stempel + '">'
      + _naEncje(z.tytul) + '</A>');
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
