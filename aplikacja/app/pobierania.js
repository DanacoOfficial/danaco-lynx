// =============================================================================
// Danaco Lynx - menedzer pobieran (proces glowny)
//
// Przechwytuje zdarzenie sesji 'will-download', sledzi postep kazdego pliku
// i udostepnia operacje pauza / wznow / anuluj oraz "pokaz w folderze".
// Pozycje ukonczone/anulowane sa utrwalane w userData/pobierania.json, aby
// przetrwaly restart (strona lynx://pobierania odtwarza z nich liste).
//
// Aktywne, trwajace pobrania NIE sa utrwalane (obiekt DownloadItem zyje tylko
// w biezacej sesji). Po restarcie przerwane pobrania oznaczane sa jako 'blad'.
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { shell } = require('electron');

let sciezkaPliku = null;
let rozglosZmiane = () => {}; // wstrzykiwane z main.js (broadcast do stron lynx://)

/** @type {Map<number, {item: import('electron').DownloadItem, stan: object}>} */
const aktywne = new Map();
/** @type {Array<object>} historia ukonczonych/anulowanych/bledow */
let historia = [];
let licznikId = 0;

function inicjuj(katalogUserData, funkcjaRozglos) {
  sciezkaPliku = path.join(katalogUserData, 'pobierania.json');
  if (typeof funkcjaRozglos === 'function') rozglosZmiane = funkcjaRozglos;
  try {
    if (fs.existsSync(sciezkaPliku)) {
      const dane = JSON.parse(fs.readFileSync(sciezkaPliku, 'utf8'));
      if (Array.isArray(dane)) historia = dane;
    }
  } catch (blad) {
    console.warn('[pobierania] Blad wczytywania:', blad.message);
    historia = [];
  }
  licznikId = historia.reduce((maks, p) => Math.max(maks, Number(p.id) || 0), 0);
}

function _utrwal() {
  if (!sciezkaPliku) return;
  try {
    fs.mkdirSync(path.dirname(sciezkaPliku), { recursive: true });
    fs.writeFileSync(sciezkaPliku, JSON.stringify(historia.slice(-500), null, 0), 'utf8');
  } catch (blad) {
    console.warn('[pobierania] Blad zapisu:', blad.message);
  }
}

/** Pelna lista: aktywne (najpierw) + historia (najnowsze pierwsze). */
function lista() {
  const trwajace = [...aktywne.values()].map((r) => r.stan);
  return [...trwajace, ...[...historia].reverse()];
}

function _powiadom() { rozglosZmiane(lista()); }

/**
 * Podpina obsluge pobierania do sesji Electrona (session.defaultSession).
 * @param {import('electron').Session} ses
 */
function podepnijSesje(ses) {
  ses.on('will-download', (_zdarzenie, item) => {
    const id = ++licznikId;
    const stan = {
      id,
      nazwa: item.getFilename(),
      url: item.getURL(),
      sciezka: '',
      calkowite: item.getTotalBytes(),
      odebrane: 0,
      stan: 'w-toku',        // w-toku | wstrzymane | ukonczone | anulowane | blad
      czasStart: new Date().toISOString(),
    };
    aktywne.set(id, { item, stan });
    _powiadom();

    item.on('updated', (_zd, powod) => {
      stan.odebrane = item.getReceivedBytes();
      stan.calkowite = item.getTotalBytes();
      stan.sciezka = item.getSavePath();
      stan.stan = item.isPaused() ? 'wstrzymane' : (powod === 'interrupted' ? 'blad' : 'w-toku');
      _powiadom();
    });

    item.once('done', (_zd, stanKoncowy) => {
      stan.odebrane = item.getReceivedBytes();
      stan.sciezka = item.getSavePath();
      stan.czasKoniec = new Date().toISOString();
      if (stanKoncowy === 'completed') stan.stan = 'ukonczone';
      else if (stanKoncowy === 'cancelled') stan.stan = 'anulowane';
      else stan.stan = 'blad';
      aktywne.delete(id);
      historia.push({ ...stan });
      _utrwal();
      _powiadom();
    });
  });
}

function pauza(id) {
  const r = aktywne.get(Number(id));
  if (r && !r.item.isPaused()) { r.item.pause(); return true; }
  return false;
}

function wznow(id) {
  const r = aktywne.get(Number(id));
  if (r && r.item.isPaused()) { r.item.resume(); return true; }
  return false;
}

function anuluj(id) {
  const r = aktywne.get(Number(id));
  if (r) { r.item.cancel(); return true; }
  return false;
}

/** Otwiera plik w menedzerze plikow (podswietla go). */
function otworzFolder(id) {
  id = Number(id);
  const r = aktywne.get(id);
  const sciezka = r ? r.stan.sciezka : (historia.find((p) => p.id === id) || {}).sciezka;
  if (sciezka && fs.existsSync(sciezka)) { shell.showItemInFolder(sciezka); return true; }
  return false;
}

/** Usuwa pozycje z historii pobieran (nie dotyczy plikow na dysku). */
function usun(id) {
  id = Number(id);
  const przed = historia.length;
  historia = historia.filter((p) => p.id !== id);
  if (historia.length !== przed) { _utrwal(); _powiadom(); return true; }
  return false;
}

/** Czysci liste ukonczonych pobieran (aktywne pozostaja). */
function wyczysc() {
  historia = [];
  _utrwal();
  _powiadom();
  return true;
}

module.exports = { inicjuj, podepnijSesje, lista, pauza, wznow, anuluj, otworzFolder, usun, wyczysc };
