// =============================================================================
// Test logiki menedzera hasel BEZ GUI (atrapa safeStorage z Electrona).
// Uruchomienie:  node app/test/hasla.test.js
// Sprawdza: szyfrowanie->odszyfrowanie, CRUD, aktualizacja, normalizacja domen,
//           dopasowanie po domenie, generator (klasy znakow, dlugosc, losowosc),
//           odmowa zapisu bez szyfrowania (brak plaintext).
// =============================================================================
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// --- Atrapa modulu 'electron' (safeStorage) ----------------------------------
let szyfrowanieDostepne = true;
const atrapaSafeStorage = {
  isEncryptionAvailable: () => szyfrowanieDostepne,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  // Odwracalna "kryptografia" na potrzeby testu (Buffer <-> string).
  encryptString: (s) => Buffer.from('ENC:' + s, 'utf8'),
  decryptString: (buf) => Buffer.from(buf).toString('utf8').replace(/^ENC:/, ''),
};
const idElectron = require.resolve('electron');
require.cache[idElectron] = new Module(idElectron);
require.cache[idElectron].exports = { safeStorage: atrapaSafeStorage };
require.cache[idElectron].loaded = true;

const hasla = require('../hasla');

let zaliczone = 0;
function ok(opis) { console.log('  OK ' + opis); zaliczone++; }

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-hasla-'));
hasla.inicjuj(katalog);

// --- 1. Normalizacja domen ----------------------------------------------------
{
  assert.equal(hasla.normalizujDomene('https://www.Danaco-Group.pl/login?x=1'), 'danaco-group.pl');
  assert.equal(hasla.normalizujDomene('intranet.danaco.local:8443'), 'intranet.danaco.local');
  assert.equal(hasla.normalizujDomene('WWW.Example.COM'), 'example.com');
  assert.equal(hasla.normalizujDomene(''), '');
  assert.ok(hasla.tozsameDomeny('https://sklep.pl/a', 'http://www.sklep.pl/b'));
  assert.ok(!hasla.tozsameDomeny('a.pl', 'b.pl'));
  ok('normalizacja i porownanie domen');
}

// --- 2. Zapis + odszyfrowanie -------------------------------------------------
{
  const w = hasla.zapisz({ domena: 'https://intranet.danaco-group.pl/', login: 'jkowalski', haslo: 'Tajne#123' });
  assert.equal(w.ok, true);
  assert.equal(w.zaktualizowano, false);
  // Plik nie moze zawierac hasla jawnym tekstem.
  const surowy = fs.readFileSync(path.join(katalog, 'hasla.json'), 'utf8');
  assert.ok(!surowy.includes('Tajne#123'), 'haslo NIE moze byc w pliku jawnie');
  const r = hasla.pobierzHaslo(w.id);
  assert.equal(r.ok, true);
  assert.equal(r.haslo, 'Tajne#123');
  ok('zapis szyfruje, odczyt odszyfrowuje, plik bez plaintext');
}

// --- 3. Aktualizacja istniejacego wpisu (ta sama domena+login) ---------------
{
  const w1 = hasla.zapisz({ domena: 'przyklad.pl', login: 'ala', haslo: 'stare' });
  const w2 = hasla.zapisz({ domena: 'https://www.przyklad.pl', login: 'ala', haslo: 'nowe' });
  assert.equal(w2.zaktualizowano, true);
  assert.equal(w2.id, w1.id, 'aktualizacja tego samego wpisu');
  assert.equal(hasla.pobierzHaslo(w1.id).haslo, 'nowe');
  ok('aktualizacja wpisu po domenie+loginie');
}

// --- 4. Dopasowanie po domenie i dane logowania ------------------------------
{
  const dop = hasla.dlaDomeny('https://intranet.danaco-group.pl/panel');
  assert.equal(dop.length, 1);
  assert.equal(dop[0].login, 'jkowalski');
  assert.ok(!('haslo' in dop[0]), 'dlaDomeny nie ujawnia hasla');
  const dl = hasla.danaLogowania('intranet.danaco-group.pl');
  assert.equal(dl.ok, true);
  assert.equal(dl.haslo, 'Tajne#123');
  assert.equal(hasla.dlaDomeny('nieznana.pl').length, 0);
  ok('dopasowanie po domenie + pobranie danych logowania');
}

// --- 5. Lista bez hasel + usuwanie -------------------------------------------
{
  const lista = hasla.lista();
  assert.ok(lista.length >= 2);
  for (const w of lista) assert.ok(!('haslo' in w) && !('hasloEnc' in w), 'lista bez sekretow');
  const id = lista[0].id;
  assert.equal(hasla.usun(id), true);
  assert.equal(hasla.usun('nieistnieje'), false);
  ok('lista nie zawiera hasel; usuwanie dziala');
}

// --- 6. Generator hasel -------------------------------------------------------
{
  const h = hasla.generujHaslo(24, { male: true, duze: true, cyfry: true, znaki: true });
  assert.equal(h.length, 24);
  assert.ok(/[a-z]/.test(h) && /[A-Z]/.test(h) && /[0-9]/.test(h), 'zawiera rozne klasy');
  // Minimalna dlugosc egzekwowana.
  assert.equal(hasla.generujHaslo(3).length, 8);
  // Tylko cyfry, gdy wybrane.
  const cyfrowe = hasla.generujHaslo(16, { male: false, duze: false, cyfry: true, znaki: false });
  assert.ok(/^[0-9]+$/.test(cyfrowe), 'tylko cyfry');
  // Losowosc: dwa kolejne hasla sie roznia.
  assert.notEqual(hasla.generujHaslo(20), hasla.generujHaslo(20));
  assert.ok(hasla.ocenaSily('aA1!aA1!aA1!aA1!') >= 3);
  ok('generator: dlugosc, klasy znakow, losowosc, ocena sily');
}

// --- 7. Odmowa zapisu bez szyfrowania (brak plaintext) -----------------------
{
  szyfrowanieDostepne = false;
  const w = hasla.zapisz({ domena: 'x.pl', login: 'x', haslo: 'x' });
  assert.equal(w.ok, false);
  assert.match(w.blad, /niedostepne/i);
  szyfrowanieDostepne = true;
  ok('brak szyfrowania => zapis odrzucony (nie ma plaintext)');
}

// Sprzatanie
try { fs.rmSync(katalog, { recursive: true, force: true }); } catch { /* ignore */ }

console.log('\nWSZYSTKIE TESTY HASEL ZALICZONE: ' + zaliczone);
