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

module.exports = {
  inicjuj, lista, dodaj, zmien, usun,
  listaCzytania, dodajDoCzytania, oznaczPrzeczytana, usunZCzytania,
};
