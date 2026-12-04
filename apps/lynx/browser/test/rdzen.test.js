// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// =============================================================================
// Test modulow rdzenia przegladarki BEZ GUI i bez Electrona.
// Uruchomienie:  node app/test/rdzen.test.js
//
// Zakres: magazyn (zapis atomowy, odpornosc na uszkodzony plik), ustawienia
// (kontrola typu i zbioru wartosci), grupy, przestrzenie robocze, notatki,
// lista do przeczytania, tarcza prywatnosci (dopasowanie domen, wyjatki),
// uprawnienia stron (domyslna odmowa, trwalosc decyzji) oraz klient rdzenia AI
// (kolejka polecen przy braku polaczenia).
//
// Dane testowe powstaja w swiezym katalogu w miejscu na pliki tymczasowe
// systemu; sprzata go system, test niczego nie kasuje.
// =============================================================================
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let zaliczone = 0;
function test(nazwa, funkcja) {
  try {
    funkcja();
    zaliczone += 1;
    console.log('  OK   ' + nazwa);
  } catch (blad) {
    console.error('  BLAD ' + nazwa + ': ' + blad.message);
    process.exitCode = 1;
  }
}

function swiezyModul(nazwa) {
  delete require.cache[require.resolve(nazwa)];
  return require(nazwa);
}

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-test-'));
// Katalog proby znika po biegu - inaczej po kazdym `npm test` zostaje
// w /tmp kolejny smiec (po dobie pracy bylo ich blisko trzysta).
process.on('exit', () => fs.rmSync(katalog, { recursive: true, force: true }));


// Sprawdzenia, ktore konczą się obietnicą - podsumowanie czeka na nie.
const zadania = [];

// --- magazyn -----------------------------------------------------------------
console.log('magazyn.js');
{
  const { Magazyn, nowyId } = require('../magazyn');

  test('zapis i odczyt przez nowa instancje', () => {
    const a = new Magazyn('probny.json', { pozycje: [] });
    a.inicjuj(katalog);
    a.dane.pozycje.push({ x: 1 });
    a.utrwal();

    const b = new Magazyn('probny.json', { pozycje: [] });
    b.inicjuj(katalog);
    assert.deepEqual(b.dane.pozycje, [{ x: 1 }]);
  });

  test('uszkodzony plik nie wywraca modulu - wracaja wartosci domyslne', () => {
    fs.writeFileSync(path.join(katalog, 'zepsuty.json'), '{ to nie jest json');
    const m = new Magazyn('zepsuty.json', { pozycje: ['domyslna'] });
    m.inicjuj(katalog);
    assert.deepEqual(m.dane.pozycje, ['domyslna']);
  });

  test('plik zapisany jest z prawami 0600', () => {
    const m = new Magazyn('prawa.json', {});
    m.inicjuj(katalog);
    m.utrwal();
    const tryb = fs.statSync(path.join(katalog, 'prawa.json')).mode & 0o777;
    assert.equal(tryb, 0o600);
  });

  test('nowyId zwraca rozne wartosci', () => {
    const zbior = new Set(Array.from({ length: 200 }, () => nowyId()));
    assert.equal(zbior.size, 200);
  });

  test('zapis nie zostawia pliku tymczasowego', () => {
    const m = new Magazyn('bez-tmp.json', {});
    m.inicjuj(katalog);
    m.utrwal();
    assert.equal(fs.existsSync(path.join(katalog, 'bez-tmp.json.tmp')), false);
  });
}

// --- ustawienia --------------------------------------------------------------
console.log('ustawienia.js');
{
  const ustawienia = swiezyModul('../ustawienia');
  ustawienia.inicjuj(katalog);

  test('nieznane pole nie trafia do magazynu', () => {
    ustawienia.zapisz({ czegosTakiegoNieMa: 'x' });
    assert.equal('czegosTakiegoNieMa' in ustawienia.pobierzWszystkie(), false);
  });

  test('pole logiczne przyjmuje wylacznie wartosc logiczna', () => {
    ustawienia.zapisz({ historiaWlaczona: 0 });
    assert.equal(ustawienia.pobierz('historiaWlaczona'), false);
    ustawienia.zapisz({ historiaWlaczona: 'tak' });
    assert.equal(ustawienia.pobierz('historiaWlaczona'), true);
  });

  test('pole wyliczeniowe odrzuca wartosc spoza zbioru', () => {
    ustawienia.zapisz({ motyw: 'ciemny' });
    ustawienia.zapisz({ motyw: 'neonowy' });
    assert.equal(ustawienia.pobierz('motyw'), 'ciemny');
  });

  test('wybor wyszukiwarki z listy ustawia jej adres', () => {
    ustawienia.zapisz({ wyszukiwarkaKlucz: 'lex' });
    assert.equal(ustawienia.pobierz('wyszukiwarka'), ustawienia.WYSZUKIWARKI.lex.adres);
  });

  test('prog usypiania przyjmuje tylko wartosci z listy', () => {
    ustawienia.zapisz({ uspianieMinuty: '60' });
    assert.equal(ustawienia.pobierz('uspianieMinuty'), '60');
    ustawienia.zapisz({ uspianieMinuty: '7' });
    assert.equal(ustawienia.pobierz('uspianieMinuty'), '60', 'wartosc spoza listy odrzucona');
  });

  test('ustawienia przezywaja ponowna inicjalizacje', () => {
    ustawienia.zapisz({ stronaStartowa: 'lynx://notatki' });
    const swieze = swiezyModul('../ustawienia');
    swieze.inicjuj(katalog);
    assert.equal(swieze.pobierz('stronaStartowa'), 'lynx://notatki');
  });
}

// --- grupy kart --------------------------------------------------------------
console.log('grupy.js');
{
  const grupy = swiezyModul('../grupy');
  grupy.inicjuj(katalog);

  test('barwa spoza palety marki jest zastepowana domyslna', () => {
    const g = grupy.dodaj('Sprawa', 'fuksja');
    assert.equal(g.barwa, 'granat');
  });

  test('zmiana nazwy i barwy grupy', () => {
    const g = grupy.dodaj('Robocza', 'zloto');
    grupy.zmien(g.id, { nazwa: 'Klient A', barwa: 'info' });
    const po = grupy.lista().find((x) => x.id === g.id);
    assert.equal(po.nazwa, 'Klient A');
    assert.equal(po.barwa, 'info');
  });

  test('usuniecie nieistniejacej grupy zwraca false', () => {
    assert.equal(grupy.usun('nie-ma-takiej'), false);
  });
}

// --- przestrzenie robocze ------------------------------------------------------
console.log('przestrzenie.js');
{
  const przestrzenie = swiezyModul('../przestrzenie');
  przestrzenie.inicjuj(katalog);

  test('zapis i odczyt przestrzeni', () => {
    const p = przestrzenie.zapisz('Sprawa Kowalski', [
      { url: 'https://a.test/', tytul: 'A', przypieta: true, grupa: null },
      { url: 'https://b.test/', tytul: 'B', przypieta: false, grupa: null },
    ], {});
    const wpis = przestrzenie.lista().find((x) => x.id === p.id);
    assert.equal(wpis.liczbaKart, 2);
    assert.equal(przestrzenie.pobierz(p.id).karty[0].przypieta, true);
  });

  test('nadpisanie po id nie tworzy drugiej przestrzeni', () => {
    const przed = przestrzenie.lista().length;
    const p = przestrzenie.lista()[0];
    przestrzenie.zapisz(p.nazwa, [{ url: 'https://c.test/', tytul: 'C' }], { id: p.id });
    assert.equal(przestrzenie.lista().length, przed);
    assert.equal(przestrzenie.pobierz(p.id).karty.length, 1);
  });

  test('sesja ostatniego zamkniecia jest odtwarzalna', () => {
    przestrzenie.zapiszOstatniaSesje([{ url: 'https://d.test/', tytul: 'D' }]);
    assert.equal(przestrzenie.ostatniaSesja().karty[0].url, 'https://d.test/');
  });
}

// --- notatki -------------------------------------------------------------------
console.log('notatki.js');
{
  const notatki = swiezyModul('../notatki');
  notatki.inicjuj(katalog);

  test('notatka zapisuje sie z etykietami i adresem zrodla', () => {
    const n = notatki.dodaj({
      tytul: 'Termin sprzeciwu',
      tresc: 'Czternascie dni od doreczenia.',
      url: 'https://przyklad.test/nakaz',
      etykiety: ['termin', 'kpc'],
    });
    assert.equal(n.url, 'https://przyklad.test/nakaz');
    assert.deepEqual(n.etykiety, ['termin', 'kpc']);
  });

  test('adres spoza http(s) nie jest zapisywany jako zrodlo', () => {
    const n = notatki.dodaj({ tytul: 'X', tresc: 'Y', url: 'javascript:alert(1)' });
    assert.equal(n.url, null);
  });

  test('wyszukiwanie obejmuje tytul, tresc i adres', () => {
    assert.equal(notatki.lista('sprzeciwu').length, 1);
    assert.equal(notatki.lista('czternascie').length, 1);
    assert.equal(notatki.lista('nie-ma-takiej-frazy').length, 0);
  });

  test('lista do przeczytania nie przyjmuje duplikatow', () => {
    notatki.dodajDoCzytania('https://a.test/x', 'A');
    const drugi = notatki.dodajDoCzytania('https://a.test/x', 'A');
    assert.equal(drugi, null);
    assert.equal(notatki.listaCzytania().length, 1);
  });

  test('oznaczenie jako przeczytana dziala w obie strony', () => {
    const p = notatki.listaCzytania()[0];
    assert.equal(notatki.oznaczPrzeczytana(p.id), true);
    assert.equal(notatki.oznaczPrzeczytana(p.id), false);
  });
}

// --- tarcza prywatnosci ----------------------------------------------------------
console.log('blokada.js');
{
  const blokada = swiezyModul('../blokada');
  blokada.inicjuj(katalog);

  // Atrapa sesji: przechwytuje filtr i pozwala wolac go wprost, synchronicznie.
  let filtr = null;
  blokada.podepnijSesje({
    webRequest: { onBeforeRequest: (_wzorce, funkcja) => { filtr = funkcja; } },
  });
  const zadanie = (url, typ, referrer) => {
    let wynik = null;
    filtr({ url, resourceType: typ, referrer }, (w) => { wynik = w; });
    return wynik;
  };

  test('domena z listy jest blokowana', () => {
    assert.equal(zadanie('https://www.google-analytics.com/collect', 'script',
      'https://przyklad.test/').cancel, true);
  });

  test('poddomena domeny z listy jest blokowana', () => {
    assert.equal(zadanie('https://a.b.doubleclick.net/x.js', 'script',
      'https://przyklad.test/').cancel, true);
  });

  test('domena spoza listy przechodzi', () => {
    assert.equal(zadanie('https://danaco-core.pl/styl.css', 'stylesheet',
      'https://przyklad.test/').cancel, false);
  });

  test('zadanie pierwszej strony nigdy nie jest blokowane', () => {
    assert.equal(zadanie('https://www.google-analytics.com/', 'mainFrame', '').cancel, false);
  });

  test('licznik zlicza zablokowane zadania per witryna', () => {
    const p = blokada.podsumowanie('https://przyklad.test/strona');
    assert.equal(p.razem, 2);
    assert.equal(p.domeny.length, 2);
  });

  test('wylaczenie tarczy na witrynie przepuszcza jej zadania', () => {
    blokada.przelaczWitryne('https://przyklad.test/');
    assert.equal(zadanie('https://www.google-analytics.com/collect', 'script',
      'https://przyklad.test/').cancel, false);
    blokada.przelaczWitryne('https://przyklad.test/'); // przywrocenie stanu
  });

  test('lista domen z formatu hosts, spisu i regul Adblocka', () => {
    const domeny = blokada.domenyZTekstu([
      '# komentarz',
      '! komentarz Adblocka',
      '0.0.0.0 sledzacy-jeden.test',
      'sledzacy-dwa.test',
      '||sledzacy-trzy.test^',
      '127.0.0.1 localhost',
      'to nie jest domena',
      'sledzacy-dwa.test',
    ].join('\n'));
    assert.deepEqual(domeny.sort(),
      ['sledzacy-dwa.test', 'sledzacy-jeden.test', 'sledzacy-trzy.test']);
  });

  // Adres innego protokolu jest odrzucany przed jakimkolwiek pobraniem, wiec
  // sprawdzenie nie potrzebuje sieci ani atrapy `net`.
  zadania.push(blokada.aktualizujZeZrodla('ftp://przyklad.test/lista.txt')
    .then((w) => {
      test('subskrypcja odrzuca adres bez http(s)', () => {
        assert.equal(w.ok, false);
        assert.match(w.blad, /http/);
      });
    }));

  test('usuniecie subskrypcji zostawia liste wbudowana', () => {
    assert.equal(blokada.usunZrodlo().ok, true);
    assert.ok(blokada.stan().liczbaDomen > 0);
    assert.equal(blokada.stan().zrodloListy, '');
  });

  test('wlasna domena jest walidowana i dopisywana do listy', () => {
    assert.equal(blokada.dodajDomene('nie jest domena'), false);
    assert.equal(blokada.dodajDomene('sledzacy.przyklad.pl'), true);
    assert.equal(blokada.dodajDomene('sledzacy.przyklad.pl'), false);
    assert.ok(blokada.stan().domenyWlasne.includes('sledzacy.przyklad.pl'));
  });
}

// --- uprawnienia stron -------------------------------------------------------------
// --- wyszukiwarki wlasne ------------------------------------------------------
{
  const u = swiezyModul('../ustawienia');
  u.inicjuj(katalog);

  test('zly klucz wyszukiwarki nie podmienia wyboru', () => {
    const przed = u.pobierz('wyszukiwarkaKlucz');
    u.zapisz({ wyszukiwarkaKlucz: 'nie-ma-takiej' });
    assert.equal(u.pobierz('wyszukiwarkaKlucz'), przed);
  });

  test('wyszukiwarka wlasna wchodzi na liste i dziala jako skrot', () => {
    u.zapisz({ wyszukiwarkiWlasne: [
      { klucz: 'nfz', nazwa: 'NFZ', adres: 'https://nfz.test/?q=' },
      { klucz: 'google', nazwa: 'Podszywka', adres: 'https://zle.test/?q=' },
      { klucz: 'zla', nazwa: 'Zla', adres: 'ftp://zle.test/?q=' },
    ] });
    const wszystkie = u.wyszukiwarki();
    assert.ok(wszystkie.nfz, 'wlasna na liscie');
    assert.equal(wszystkie.google.nazwa, 'Google', 'wbudowanej nie da sie podmienic');
    assert.equal(wszystkie.zla, undefined, 'adres bez http(s) odsiany');
    const skrot = u.rozpoznajSkrot('nfz zasilek');
    assert.equal(skrot.adres, 'https://nfz.test/?q=');
    assert.equal(skrot.fraza, 'zasilek');
  });

  test('wybor wlasnej wyszukiwarki ustawia jej adres', () => {
    u.zapisz({ wyszukiwarkaKlucz: 'nfz' });
    assert.equal(u.pobierz('wyszukiwarka'), 'https://nfz.test/?q=');
    u.zapisz({ wyszukiwarkiWlasne: [] });
  });
}

console.log('uprawnienia.js');
{
  const uprawnienia = swiezyModul('../uprawnienia');
  const zapytania = [];
  uprawnienia.inicjuj(katalog, (z) => zapytania.push(z));

  let obslugaZadania = null;
  let obslugaSprawdzenia = null;
  uprawnienia.podepnijSesje({
    setPermissionRequestHandler: (f) => { obslugaZadania = f; },
    setPermissionCheckHandler: (f) => { obslugaSprawdzenia = f; },
  });

  test('nieznane pochodzenie dostaje odmowe bez pytania', () => {
    let decyzja = null;
    obslugaZadania({ getURL: () => 'to nie jest url' }, 'media',
      (w) => { decyzja = w; }, { requestingUrl: '' });
    assert.equal(decyzja, false);
  });

  test('pierwsze zapytanie trafia do uzytkownika, nie do automatu', () => {
    let decyzja = 'brak';
    obslugaZadania({ getURL: () => 'https://kamera.test/a' }, 'media',
      (w) => { decyzja = w; }, { requestingUrl: 'https://kamera.test/a' });
    assert.equal(decyzja, 'brak');
    assert.equal(zapytania.length, 1);
    assert.equal(zapytania[0].origin, 'https://kamera.test');
  });

  test('zgoda uzytkownika dociera do strony i jest zapamietana', () => {
    let decyzja = 'brak';
    obslugaZadania({ getURL: () => 'https://kamera.test/a' }, 'media',
      (w) => { decyzja = w; }, { requestingUrl: 'https://kamera.test/a' });
    const ostatnie = zapytania[zapytania.length - 1];
    uprawnienia.rozstrzygnij(ostatnie['klucz'], true, true);
    assert.equal(decyzja, true);
    assert.equal(obslugaSprawdzenia(null, 'media', 'https://kamera.test/a'), true);
  });

  test('zapamietana zgoda dziala bez ponownego pytania', () => {
    const przed = zapytania.length;
    let decyzja = null;
    obslugaZadania({ getURL: () => 'https://kamera.test/b' }, 'media',
      (w) => { decyzja = w; }, { requestingUrl: 'https://kamera.test/b' });
    assert.equal(decyzja, true);
    assert.equal(zapytania.length, przed);
  });

  test('czyszczenie danych witryny zdejmuje jej zgody', () => {
    assert.equal(uprawnienia.usunDlaOrigin('https://kamera.test'), 1);
    assert.equal(obslugaSprawdzenia(null, 'media', 'https://kamera.test/a'), false);
  });
}

// --- klient rdzenia AI ----------------------------------------------------------------
console.log('ai-rdzen.js');
{
  const { KlientAI, TOR_DOMYSLNY } = require('../ai-rdzen');
  const klient = new KlientAI(() => ({ aiUrl: 'ws://127.0.0.1:1', aiToken: 't' }), () => {});

  test('polecenie bez polaczenia trafia do kolejki', () => {
    assert.equal(klient.polecenie('pierwsze'), 'w-kolejce');
    assert.equal(klient.polecenie('drugie', { tor: 'group' }), 'w-kolejce');
    assert.equal(klient.stanBiezacy().wKolejce, 2);
  });

  test('kolejka zachowuje kolejnosc i przypisanie do toru', () => {
    assert.equal(klient._kolejka[0].tekst, 'pierwsze');
    assert.equal(klient._kolejka[0].tor, TOR_DOMYSLNY);
    assert.equal(klient._kolejka[1].tor, 'group');
  });

  test('stan poczatkowy to rozlaczony', () => {
    assert.equal(klient.stanBiezacy().stan, 'rozlaczony');
  });
}

// --- eksport i import danych -------------------------------------------------
console.log('dane.js');
{
  // Kolejnosc ma znaczenie: `dane` musi zobaczyc TE SAME instancje modulow, na
  // ktorych pracuje test, wiec ladujemy je pierwsze i inicjujemy przed nim.
  const zakladki = swiezyModul('../zakladki');
  const notatki2 = swiezyModul('../notatki');
  const grupy2 = swiezyModul('../grupy');
  const przestrzenie2 = swiezyModul('../przestrzenie');
  const ustawienia2 = swiezyModul('../ustawienia');
  for (const m of [zakladki, notatki2, grupy2, przestrzenie2, ustawienia2]) m.inicjuj(katalog);
  const dane = swiezyModul('../dane');

  zakladki.dodaj('https://danaco-lex.pl/', 'Danaco LEX');
  notatki2.dodaj({ tytul: 'Do przeniesienia', tresc: 'tresc', etykiety: ['proba'] });
  grupy2.dodaj('Sprawa', 'zloto');
  przestrzenie2.zapisz('Robocza', [{ url: 'https://danaco-lex.pl/', tytul: 'LEX' }], {});

  const plik = path.join(katalog, 'przenosiny.json');

  test('eksport zapisuje plik z podsumowaniem', () => {
    const w = dane.eksportuj(plik);
    assert.equal(w.ok, true);
    assert.ok(w.podsumowanie.zakladki >= 1 && w.podsumowanie.notatki >= 1);
  });

  test('plik NIE zawiera tokenow ani hasel', () => {
    const tresc = fs.readFileSync(plik, 'utf8');
    assert.equal(/aiToken|rdzenToken|haslo/i.test(tresc), false);
  });

  test('plik obcego produktu jest odrzucany', () => {
    const obcy = path.join(katalog, 'obcy.json');
    fs.writeFileSync(obcy, JSON.stringify({ produkt: 'Inna Przegladarka' }));
    assert.equal(dane.importuj(obcy).ok, false);
  });

  test('plik z nowszego wydania jest odrzucany', () => {
    const nowszy = path.join(katalog, 'nowszy.json');
    fs.writeFileSync(nowszy, JSON.stringify({ produkt: 'Danaco Lynx', wersjaPliku: 99 }));
    assert.equal(dane.importuj(nowszy).ok, false);
  });

  test('import doklada dane bez kasowania biezacych', () => {
    const przedNotatek = notatki2.lista('').length;
    const w = dane.importuj(plik);
    assert.equal(w.ok, true);
    // Zakladka o tym samym adresie nie dubluje sie; notatka dokłada sie zawsze.
    assert.equal(w.dodane.zakladki, 0);
    assert.ok(w.dodane.notatki >= 1);
    // Stan czytamy swiezym modulem - tak samo widzi go przegladarka po starcie.
    const poImporcie = swiezyModul('../notatki');
    poImporcie.inicjuj(katalog);
    assert.equal(poImporcie.lista('').length, przedNotatek + w.dodane.notatki);
  });
}

Promise.all(zadania).then(() => {
  console.log('\nZaliczone sprawdzenia: ' + zaliczone);
  console.log('Katalog danych testowych: ' + katalog);
  if (process.exitCode) console.log('SA BLEDY');
  else console.log('WSZYSTKO PRZESZLO');
});
