// Danaco Lynx - menu podreczne na stronie (prawy przycisk myszy).
// Buduje menu z tego, w co operator kliknal: odsylacz, obraz, zaznaczenie,
// pole edycyjne albo pusty obszar strony. Pozycje Danaco (LEX, panel AI)
// pojawiaja sie tylko przy zaznaczonym tekscie.
'use strict';

const { Menu, MenuItem, clipboard, shell } = require('electron');

const ustawienia = require('./ustawienia');
const notatki = require('./notatki');
const { dziennik } = require('./dziennik');

const dz = dziennik('menu-strony');

/** Ile znakow zaznaczenia pokazujemy w etykiecie pozycji menu. */
const DLUGOSC_PODGLADU = 24;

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
      dodaj({
        label: 'Otwórz w karcie prywatnej',
        click: () => akcje.nowaKarta(dane.linkURL, { prywatna: true }),
      });
      dodaj({
        label: 'Kopiuj adres odsyłacza',
        click: () => clipboard.writeText(dane.linkURL),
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
        click: () => akcje.doAI(fraza, wc),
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
      dodaj({ label: 'Cofnij', role: 'undo' });
      dodaj({ label: 'Ponów', role: 'redo' });
      rozdzielnik();
      dodaj({ label: 'Wytnij', role: 'cut', enabled: dane.editFlags.canCut });
      dodaj({ label: 'Kopiuj', role: 'copy', enabled: dane.editFlags.canCopy });
      dodaj({ label: 'Wklej', role: 'paste', enabled: dane.editFlags.canPaste });
      dodaj({ label: 'Zaznacz wszystko', role: 'selectAll' });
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
