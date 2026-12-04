// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - notatnik i lista do przeczytania (proces glowny).
// Notatka moze byc zwiazana z adresem strony (wycinek zaznaczenia) albo wolna.
'use strict';

const { Magazyn, nowyId } = require('./magazyn');

const LIMIT_TRESCI = 20000;

const magazyn = new Magazyn('notatki.json', { notatki: [], doPrzeczytania: [] });

function inicjuj(katalogUserData) { magazyn.inicjuj(katalogUserData); }

// Notatki
function lista(fraza) {
  const szukane = String(fraza || '').trim().toLowerCase();
  const wszystkie = magazyn.dane.notatki.slice().reverse();
  if (!szukane) return wszystkie;
  return wszystkie.filter((n) =>
    (n.tytul + ' ' + n.tresc + ' ' + (n.url || '')).toLowerCase().includes(szukane));
}

function dodaj(wpis) {
  const w = wpis || {};
  const notatka = {
    id: nowyId(),
    tytul: String(w.tytul || 'Notatka').slice(0, 120),
    tresc: String(w.tresc || '').slice(0, LIMIT_TRESCI),
    url: typeof w.url === 'string' && /^https?:/i.test(w.url) ? w.url : null,
    etykiety: Array.isArray(w.etykiety) ? w.etykiety.slice(0, 8).map((e) => String(e).slice(0, 30)) : [],
    utworzona: new Date().toISOString(),
  };
  magazyn.dane.notatki.push(notatka);
  magazyn.utrwal();
  return notatka;
}

function zmien(id, czesc) {
  const n = magazyn.dane.notatki.find((x) => x.id === id);
  if (!n) return null;
  if (typeof czesc.tytul === 'string') n.tytul = czesc.tytul.slice(0, 120);
  if (typeof czesc.tresc === 'string') n.tresc = czesc.tresc.slice(0, LIMIT_TRESCI);
  if (Array.isArray(czesc.etykiety)) n.etykiety = czesc.etykiety.slice(0, 8).map((e) => String(e).slice(0, 30));
  n.zmieniona = new Date().toISOString();
  magazyn.utrwal();
  return n;
}

function usun(id) {
  const przed = magazyn.dane.notatki.length;
  magazyn.dane.notatki = magazyn.dane.notatki.filter((n) => n.id !== id);
  if (magazyn.dane.notatki.length === przed) return false;
  magazyn.utrwal();
  return true;
}

// Lista do przeczytania
function listaCzytania() { return magazyn.dane.doPrzeczytania.slice().reverse(); }

function dodajDoCzytania(url, tytul) {
  if (!/^https?:/i.test(String(url || ''))) return null;
  if (magazyn.dane.doPrzeczytania.some((p) => p.url === url)) return null;
  const pozycja = {
    id: nowyId(),
    url: String(url),
    tytul: String(tytul || url).slice(0, 200),
    przeczytana: false,
    dodana: new Date().toISOString(),
  };
  magazyn.dane.doPrzeczytania.push(pozycja);
  magazyn.utrwal();
  return pozycja;
}

function oznaczPrzeczytana(id) {
  const p = magazyn.dane.doPrzeczytania.find((x) => x.id === id);
  if (!p) return false;
  p.przeczytana = !p.przeczytana;
  magazyn.utrwal();
  return p.przeczytana;
}

function usunZCzytania(id) {
  const przed = magazyn.dane.doPrzeczytania.length;
  magazyn.dane.doPrzeczytania = magazyn.dane.doPrzeczytania.filter((p) => p.id !== id);
  if (magazyn.dane.doPrzeczytania.length === przed) return false;
  magazyn.utrwal();
  return true;
}

/**
 * Notatka jako dokument Markdown: tytul naglowkiem, pod nim wiersz zrodla
 * i etykiet, dalej sama tresc. Plik ma byc czytelny takze wtedy, gdy trafi
 * do pisma albo do repozytorium kancelarii, wiec naglowek jest krotki.
 */
function doMarkdown(id) {
  const n = magazyn.dane.notatki.find((x) => x.id === id);
  if (!n) return null;
  const wiersze = ['# ' + (n.tytul || 'Notatka'), ''];
  const meta = [];
  if (n.url) meta.push('Źródło: ' + n.url);
  if (n.utworzona) meta.push('Utworzona: ' + n.utworzona.slice(0, 16).replace('T', ' '));
  if (n.etykiety && n.etykiety.length) meta.push('Etykiety: ' + n.etykiety.join(', '));
  if (meta.length) wiersze.push(meta.join('  \n'), '');
  wiersze.push(String(n.tresc || ''), '');
  return { notatka: n, tekst: wiersze.join('\n') };
}

/** Nazwa pliku z tytulu notatki: same znaki, ktore przezyja kazdy system. */
function nazwaPliku(tytul) {
  const czysty = String(tytul || 'notatka')
    // Kreskowane l nie ma postaci rozlozonej, wiec normalizacja go nie zdejmie.
    .replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();
  return (czysty || 'notatka') + '.md';
}

module.exports = {
  inicjuj, lista, dodaj, zmien, usun, doMarkdown, nazwaPliku,
  listaCzytania, dodajDoCzytania, oznaczPrzeczytana, usunZCzytania,
};
