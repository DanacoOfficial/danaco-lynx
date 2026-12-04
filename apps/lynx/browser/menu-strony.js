// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - menu podreczne na stronie (prawy przycisk myszy).
// Buduje menu z tego, w co operator kliknal: odsylacz, obraz, zaznaczenie,
// pole edycyjne albo pusty obszar strony. Pozycje Danaco (LEX, panel AI)
// pojawiaja sie tylko przy zaznaczonym tekscie.
'use strict';

const { Menu, MenuItem, clipboard, shell } = require('electron');

const ustawienia = require('./ustawienia');
const notatki = require('./notatki');
const zakladki = require('./zakladki');
const { dziennik } = require('./dziennik');

const dz = dziennik('menu-strony');

/** Ile znakow zaznaczenia pokazujemy w etykiecie pozycji menu. */
const DLUGOSC_PODGLADU = 24;

/** Ile podpowiedzi pisowni pokazujemy nad menu pola edycyjnego. */
const LIMIT_PODPOWIEDZI = 5;

function _skrot(tekst) {
  const t = String(tekst || '').replace(/\s+/g, ' ').trim();
  return t.length > DLUGOSC_PODGLADU ? t.slice(0, DLUGOSC_PODGLADU - 1) + '…' : t;
}

/**
 * Podpina menu podreczne do widokow kart.
 * @param {import('electron').WebContents} wc tresc karty
 * @param {{nowaKarta: Function, doAI: Function, powiadom: Function}} akcje
 */
function podepnij(wc, akcje) {
  wc.on('context-menu', (_zdarzenie, dane) => {
    dz.informacja('menu podreczne strony', dane.linkURL || dane.srcURL || dane.pageURL || '');
    const menu = new Menu();
    const dodaj = (opcje) => menu.append(new MenuItem(opcje));
    const rozdzielnik = () => menu.append(new MenuItem({ type: 'separator' }));

    // Odsylacz pod kursorem.
    if (dane.linkURL) {
      dodaj({
        label: 'Otwórz w nowej karcie',
        click: () => akcje.nowaKarta(dane.linkURL),
      });
      if (typeof akcje.podzial === 'function') {
        dodaj({
          label: 'Otwórz w widoku dzielonym',
          click: () => akcje.podzial(akcje.nowaKarta(dane.linkURL, { wTle: true })),
        });
      }
      dodaj({
        label: 'Otwórz w karcie prywatnej',
        click: () => akcje.nowaKarta(dane.linkURL, { prywatna: true }),
      });
      dodaj({
        label: 'Kopiuj adres odsyłacza',
        click: () => clipboard.writeText(dane.linkURL),
      });
      // Odsylacz da sie odlozyc na pozniej bez otwierania go w karcie:
      // zakladka dla rzeczy stalych, lista do przeczytania dla jednorazowych.
      dodaj({
        label: 'Dodaj odsyłacz do zakładek',
        click: () => {
          const ok = zakladki.dodaj(dane.linkURL, dane.linkText || dane.linkURL);
          akcje.powiadom(ok ? 'Dodano zakładkę.' : 'Ten adres jest już w zakładkach.');
        },
      });
      dodaj({
        label: 'Dodaj do listy do przeczytania',
        click: () => {
          const p = notatki.dodajDoCzytania(dane.linkURL, dane.linkText || dane.linkURL);
          akcje.powiadom(p ? 'Dodano do listy do przeczytania.'
            : 'Ten adres jest już na liście do przeczytania.');
        },
      });
      dodaj({
        label: 'Otwórz w domyślnej przeglądarce',
        click: () => { if (/^https?:/i.test(dane.linkURL)) shell.openExternal(dane.linkURL); },
      });
      rozdzielnik();
    }

    // Obraz pod kursorem.
    if (dane.mediaType === 'image' && dane.srcURL) {
      dodaj({
        label: 'Otwórz obraz w nowej karcie',
        click: () => akcje.nowaKarta(dane.srcURL),
      });
      dodaj({ label: 'Kopiuj obraz', role: 'copyImage' });
      dodaj({
        label: 'Kopiuj adres obrazu',
        click: () => clipboard.writeText(dane.srcURL),
      });
      dodaj({
        label: 'Zapisz obraz',
        click: () => wc.downloadURL(dane.srcURL),
      });
      rozdzielnik();
    }

    // Zaznaczony tekst.
    if (dane.selectionText) {
      const fraza = dane.selectionText.trim();
      dodaj({ label: 'Kopiuj', role: 'copy' });
      dodaj({
        label: 'Szukaj: ' + _skrot(fraza),
        click: () => akcje.nowaKarta(ustawienia.pobierz('wyszukiwarka') + encodeURIComponent(fraza)),
      });
      dodaj({
        label: 'Szukaj w Danaco LEX',
        click: () => akcje.nowaKarta('https://danaco-lex.pl/akty?q=' + encodeURIComponent(fraza)),
      });
      dodaj({
        label: 'Wyjaśnij w Danaco AI',
        click: () => akcje.doAI(fraza, wc, 'wyjasnij'),
      });
      dodaj({
        label: 'Przetłumacz na polski w Danaco AI',
        click: () => akcje.doAI(fraza, wc, 'tlumacz'),
      });
      // Cytat z adresem zrodla: to, czego wymaga notatka sluzbowa, jednym
      // kliknieciem zamiast skladania z dwoch kopiowan.
      dodaj({
        label: 'Kopiuj z odsyłaczem do źródła',
        click: () => clipboard.writeText('> ' + fraza.replace(/\n/g, '\n> ')
          + '\n\n— [' + (wc.getTitle ? wc.getTitle() || wc.getURL() : wc.getURL())
          + '](' + wc.getURL() + ')'),
      });
      dodaj({
        label: 'Zapisz jako notatkę',
        click: () => {
          notatki.dodaj({
            tytul: _skrot(fraza) || 'Wycinek',
            tresc: fraza,
            url: wc.getURL(),
            etykiety: ['wycinek'],
          });
          akcje.powiadom('Zapisano wycinek w notatniku.');
        },
      });
      rozdzielnik();
    }

    // Pole edycyjne.
    if (dane.isEditable) {
      // Podpowiedzi pisowni stoja na samej gorze menu: przy blednym slowie
      // to jedyne, po co operator siega prawym przyciskiem.
      if (dane.misspelledWord) {
        const propozycje = (dane.dictionarySuggestions || []).slice(0, LIMIT_PODPOWIEDZI);
        if (!propozycje.length) {
          dodaj({ label: 'Brak podpowiedzi pisowni', enabled: false });
        }
        for (const slowo of propozycje) {
          dodaj({ label: slowo, click: () => wc.replaceMisspelling(slowo) });
        }
        dodaj({
          label: 'Dodaj „' + _skrot(dane.misspelledWord) + '" do słownika',
          click: () => wc.session.addWordToSpellCheckerDictionary(dane.misspelledWord),
        });
        rozdzielnik();
      }
      dodaj({ label: 'Cofnij', role: 'undo' });
      dodaj({ label: 'Ponów', role: 'redo' });
      rozdzielnik();
      dodaj({ label: 'Wytnij', role: 'cut', enabled: dane.editFlags.canCut });
      dodaj({ label: 'Kopiuj', role: 'copy', enabled: dane.editFlags.canCopy });
      dodaj({ label: 'Wklej', role: 'paste', enabled: dane.editFlags.canPaste });
      dodaj({ label: 'Zaznacz wszystko', role: 'selectAll' });
      rozdzielnik();
    }

    // Wideo pod kursorem: obraz w obrazie i sterowanie odtwarzaniem robi sama
    // strona, wiec wystarczy polecenie w jej kontekscie.
    if (dane.mediaType === 'video') {
      dodaj({
        label: 'Obraz w obrazie',
        click: () => wc.executeJavaScript(
          "(() => { const v = [...document.querySelectorAll('video')]"
          + ".find((e) => !e.paused) || document.querySelector('video');"
          + " if (v && v.requestPictureInPicture) v.requestPictureInPicture(); })()",
          true).catch(() => { /* strona moze zabronic */ }),
      });
      rozdzielnik();
    }

    // Zawsze dostepne dzialania na stronie.
    dodaj({
      label: 'Wstecz',
      enabled: wc.navigationHistory.canGoBack(),
      click: () => wc.navigationHistory.goBack(),
    });
    dodaj({
      label: 'Dalej',
      enabled: wc.navigationHistory.canGoForward(),
      click: () => wc.navigationHistory.goForward(),
    });
    dodaj({ label: 'Odśwież', click: () => wc.reload() });
    rozdzielnik();
    dodaj({ label: 'Kopiuj adres strony', click: () => clipboard.writeText(wc.getURL()) });
    // Zakladka, zrzut i wydruk sa w menu glownym i na skrotach - prawy przycisk
    // to najkrotsza droga do nich przy samej stronie.
    // Okno witryny-aplikacji nie ma paska zakladek ani modulu zrzutow karty,
    // wiec te pozycje pojawiaja sie tylko tam, gdzie dzialaja.
    if (typeof akcje.zakladka === 'function') {
      dodaj({ label: 'Dodaj/usuń zakładkę', click: () => akcje.zakladka() });
    }
    if (typeof akcje.zrzut === 'function') {
      dodaj({
        label: 'Zrzut strony',
        click: async () => {
          const w = await akcje.zrzut();
          akcje.powiadom(w && w.ok ? 'Zapisano zrzut strony.' : 'Zrzut się nie udał.');
        },
      });
    }
    if (typeof akcje.zapiszStrone === 'function') {
      dodaj({
        label: 'Zapisz stronę…',
        click: async () => {
          const w = await akcje.zapiszStrone();
          if (w && w.anulowano) return;
          akcje.powiadom(w && w.ok ? 'Zapisano stronę: ' + w.sciezka
            : (w && w.blad) || 'Nie udało się zapisać strony.');
        },
      });
    }
    if (typeof akcje.pdf === 'function') {
      dodaj({
        label: 'Zapisz stronę jako PDF',
        click: async () => {
          const w = await akcje.pdf();
          akcje.powiadom(w && w.ok ? 'Zapisano wydruk PDF.' : 'Wydruk się nie udał.');
        },
      });
    }
    dodaj({ label: 'Drukuj…', click: () => wc.print({}) });
    dodaj({ label: 'Streść w Danaco AI', click: () => akcje.doAI(null, wc) });
    rozdzielnik();
    dodaj({
      label: 'Pokaż źródło strony',
      click: () => akcje.nowaKarta('view-source:' + wc.getURL()),
    });
    dodaj({
      label: 'Zbadaj element',
      click: () => wc.inspectElement(dane.x, dane.y),
    });
    dodaj({
      label: 'Konsola strony',
      click: () => { if (typeof akcje.konsola === 'function') akcje.konsola(); },
    });

    menu.popup();
  });
}

module.exports = { podepnij };
