// Danaco Lynx - podglad ruchu sieciowego karty (panel inspekcji).
// Zbiera zadania z sesji i trzyma je per webContents, zeby dok konsoli mogl
// pokazac liste zapytan biezacej karty bez otwierania DevTools.
'use strict';

/** Ile zadan pamietamy dla jednej karty. */
const POJEMNOSC = 300;

/** @type {Map<number, Array<object>>} zadania wg webContents.id */
const wedlugKarty = new Map();
/** @type {Map<string, number>} czas startu zadania (do pomiaru czasu odpowiedzi) */
const starty = new Map();

function _bufor(idKarty) {
  if (!wedlugKarty.has(idKarty)) wedlugKarty.set(idKarty, []);
  return wedlugKarty.get(idKarty);
}

function _dopisz(idKarty, wpis) {
  if (!Number.isInteger(idKarty) || idKarty < 0) return;
  const lista = _bufor(idKarty);
  lista.push(wpis);
  if (lista.length > POJEMNOSC) wedlugKarty.set(idKarty, lista.slice(-POJEMNOSC));
}

function _rozmiar(naglowki) {
  if (!naglowki) return 0;
  for (const [nazwa, wartosc] of Object.entries(naglowki)) {
    if (nazwa.toLowerCase() !== 'content-length') continue;
    const liczba = Number(Array.isArray(wartosc) ? wartosc[0] : wartosc);
    return Number.isFinite(liczba) ? liczba : 0;
  }
  return 0;
}

/** Podpina zbieranie do sesji (raz na sesje). */
function podepnijSesje(sesja) {
  const filtr = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };

  sesja.webRequest.onSendHeaders(filtr, (szczegoly) => {
    starty.set(String(szczegoly.id), Date.now());
  });

  sesja.webRequest.onCompleted(filtr, (szczegoly) => {
    const start = starty.get(String(szczegoly.id));
    starty.delete(String(szczegoly.id));
    _dopisz(szczegoly.webContentsId, {
      url: szczegoly.url,
      metoda: szczegoly.method,
      rodzaj: szczegoly.resourceType,
      status: szczegoly.statusCode,
      zPamieci: Boolean(szczegoly.fromCache),
      rozmiar: _rozmiar(szczegoly.responseHeaders),
      czasMs: start ? Date.now() - start : 0,
      blad: '',
      czas: Date.now(),
    });
  });

  sesja.webRequest.onErrorOccurred(filtr, (szczegoly) => {
    const start = starty.get(String(szczegoly.id));
    starty.delete(String(szczegoly.id));
    _dopisz(szczegoly.webContentsId, {
      url: szczegoly.url,
      metoda: szczegoly.method,
      rodzaj: szczegoly.resourceType,
      status: 0,
      zPamieci: false,
      rozmiar: 0,
      czasMs: start ? Date.now() - start : 0,
      // Blokada tarczy zglasza sie tu jako net::ERR_BLOCKED_BY_CLIENT.
      blad: String(szczegoly.error || 'blad'),
      czas: Date.now(),
    });
  });
}

/** Lista zadan karty (najnowsze na koncu). */
function lista(idKarty) {
  return (wedlugKarty.get(idKarty) || []).slice();
}

/** Czysci bufor karty (przycisk w panelu albo nowa nawigacja). */
function wyczysc(idKarty) {
  wedlugKarty.delete(idKarty);
}

/** Podsumowanie: liczba zadan, sumaryczny rozmiar, liczba bledow. */
function podsumowanie(idKarty) {
  const l = lista(idKarty);
  return {
    zadan: l.length,
    rozmiar: l.reduce((s, z) => s + (Number(z.rozmiar) || 0), 0),
    bledow: l.filter((z) => z.blad || (z.status >= 400)).length,
  };
}

module.exports = { podepnijSesje, lista, wyczysc, podsumowanie };
