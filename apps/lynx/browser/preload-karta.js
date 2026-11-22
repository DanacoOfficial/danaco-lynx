// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - preload widokow kart (tresc stron WWW)
// BEZPIECZENSTWO: strony z internetu NIE dostaja zadnego API.
// Minimalny most jest udostepniany WYLACZNIE stronom wewnetrznym lynx://
// (potrzebny stronie ostrzezenia certyfikatu do dodania wyjatku).
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * BEZPIECZENSTWO: kazda strona lynx:// dostaje TYLKO te czesc mostu, ktorej
 * uzywa. Wczesniej wszystkie 23 strony widzialy caly most - w tym hasla
 * i zapis ustawien - wiec bledna strona albo wklejony skrypt siegal calosci
 * (audyt 16.09.2026). Wspolne minimum ma kazda strona; reszta wedlug spisu.
 */
const WSPOLNE = ['nawiguj', 'nowaKarta', 'systemWersje', 'kopiujTekst'];
const ZAKRESY = {
  start: ['zakladkiLista', 'historiaLista', 'czytanieLista', 'notatkiLista', 'kontaAktywne',
    'pulpitPogoda', 'pulpitPoczta', 'pulpitKalendarz', 'koszSpis', 'koszPrzywroc', 'naZakladki', 'aplikacjeLista', 'aplikacjeUruchom',
    'kontaZmien'],
  historia: ['historiaLista', 'historiaUsun', 'historiaPrzywroc', 'historiaWyczysc', 'historiaCsv'],
  zakladki: ['zakladkiLista', 'zakladkiUsun', 'zakladkiZmienTytul',
    'zakladkiZmien', 'zakladkiPrzesun', 'zakladkiZmienFolder',
    'zakladkiImportujPlik', 'zakladkiEksportujPlik', 'naZakladki'],
  pobierania: ['pobieraniaLista', 'pobieraniaPauza', 'pobieraniaWznow', 'pobieraniaAnuluj',
    'pobieraniaOtworzFolder', 'pobieraniaOtworzPlik', 'pobieraniaUsun', 'pobieraniaWyczysc',
    'naPobierania'],
  hasla: ['haslaStan', 'haslaLista', 'haslaPobierz', 'haslaKopiuj', 'haslaGeneruj', 'haslaUsun', 'haslaZapisz'],
  rozszerzenia: ['rozszLista', 'rozszStanWarstwy', 'rozszWlacz', 'rozszWylacz', 'rozszUsun',
    'rozszZaladujRozpakowane', 'rozszOtworz', 'rozszZainstalujZPliku'],
  certyfikaty: ['certLista', 'certUsun'],
  'ostrzezenie-cert': ['dodajWyjatekCert'],
  ustawienia: ['ustawieniaPobierz', 'ustawieniaZapisz', 'ustawieniaDomyslne', 'wskazKatalog', 'daneEksportuj', 'daneImportuj',
    'wyczyscWszystko'],
  notatki: ['notatkiLista', 'notatkiDodaj', 'notatkiZmien', 'notatkiUsun', 'notatkiDoPliku',
    'czytanieLista', 'czytanieDodaj', 'czytanieOznacz', 'czytanieUsun'],
  czytnik: ['czytnikOstatni', 'notatkiDodaj', 'czytanieDodaj', 'ustawieniaPobierz', 'ustawieniaZapisz'],
  zrzuty: ['zrzutyLista', 'zrzutyOtworzFolder', 'zrzutyOtworzPlik', 'zrzutyUsun'],
  przestrzenie: ['przestrzenieLista', 'przestrzenieZapisz', 'przestrzenieOtworz',
    'przestrzenieUsun'],
  uprawnienia: ['uprawnieniaLista', 'uprawnieniaUstaw', 'uprawnieniaUsun'],
  tarcza: ['tarczaStan', 'tarczaPodsumowanie', 'tarczaPrzelaczGlobalnie',
    'tarczaDodajDomene', 'tarczaUsunDomene', 'tarczaAktualizujListe', 'tarczaUsunZrodlo'],
  'dane-witryn': ['daneWitrynSpis', 'daneWitrynWyczysc', 'wyczyscDaneWitryny', 'wyczyscWszystko',
    'powiekszeniaSpis', 'powiekszeniaZapomnij'],
  zadania: ['zadaniaSpis', 'zadaniaUspijKarte', 'zadaniaPrzelaczKarte', 'zadaniaZamknijKarte'],
  ai: ['aiStanPolaczenia', 'aiOdswiezStan', 'aiKonta', 'aiPolacz', 'ustawieniaPobierz'],
  aplikacje: ['aplikacjeLista', 'aplikacjeZainstaluj', 'aplikacjeUsun', 'aplikacjeUruchom'],
  danaco: ['uslugiSpis', 'uslugiStan', 'aplikacjeZainstaluj', 'aplikacjeUruchom'],
  konta: ['kontaLista', 'kontaAktywne', 'kontaDodaj', 'kontaZmien', 'kontaUsun',
    'kontaPrzelacz', 'kontaBarwy'],
  skroty: [],
  informacje: [],
};

/** Nazwa strony z adresu lynx://<nazwa>. */
function _nazwaStrony() {
  return String(window.location.hostname || window.location.pathname || '')
    .replace(/^\/+|\/+$/g, '').toLowerCase();
}

/** Zawezenie mostu do zakresu strony. Nieznana strona dostaje samo minimum. */
function _zawez(pelny) {
  const nazwa = _nazwaStrony();
  const dozwolone = new Set(WSPOLNE.concat(ZAKRESY[nazwa] || []));
  const waski = {};
  for (const klucz of Object.keys(pelny)) {
    if (dozwolone.has(klucz)) waski[klucz] = pelny[klucz];
  }
  return waski;
}

if (window.location.protocol === 'lynx:') {
  // BEZPIECZENSTWO: to API dostaja WYLACZNIE zaufane strony wewnetrzne lynx://
  // (biala lista w protokol.js). Strony z internetu nie przechodza tego warunku.
  contextBridge.exposeInMainWorld('lynxWewnetrzne', _zawez({
    /**
     * Dodaje wyjatek certyfikatu dla hosta i ponawia nawigacje do url.
     * Wywolywane ze strony lynx://ostrzezenie-cert.
     */
    dodajWyjatekCert: (host, url) => ipcRenderer.invoke('cert:dodaj-wyjatek', host, url),

    // Nawigacja (strona startowa, kafle, klikniecia w liscie)
    nawiguj: (tekst) => ipcRenderer.invoke('karta:nawiguj', tekst),
    nowaKarta: (url) => ipcRenderer.invoke('karta:nowa', url),
    // Schowek dla stron wewnetrznych: kopiowanie adresu z listy bez pytania
    // o uprawnienie, ktore i tak konczyloby sie odmowa na lynx://.
    kopiujTekst: (tekst) => ipcRenderer.invoke('schowek:zapisz', tekst),

    // Historia
    historiaLista: (opcje) => ipcRenderer.invoke('historia:lista', opcje),
    historiaUsun: (id) => ipcRenderer.invoke('historia:usun', id),
    historiaPrzywroc: (wpis) => ipcRenderer.invoke('historia:przywroc', wpis),
    historiaWyczysc: (odKiedy) => ipcRenderer.invoke('historia:wyczysc', odKiedy),
    historiaCsv: (opcje) => ipcRenderer.invoke('historia:csv', opcje),

    // Zakladki
    zakladkiLista: () => ipcRenderer.invoke('zakladki:lista'),
    zakladkiDodaj: (url, tytul) => ipcRenderer.invoke('zakladki:dodaj', url, tytul),
    zakladkiUsun: (id) => ipcRenderer.invoke('zakladki:usun', id),
    zakladkiZmienTytul: (id, tytul) => ipcRenderer.invoke('zakladki:zmien-tytul', id, tytul),
    zakladkiZmien: (id, czesc) => ipcRenderer.invoke('zakladki:zmien', id, czesc),
    zakladkiPrzesun: (id, krok) => ipcRenderer.invoke('zakladki:przesun', id, krok),
    zakladkiFoldery: () => ipcRenderer.invoke('zakladki:foldery'),
    zakladkiZmienFolder: (stara, nowa) => ipcRenderer.invoke('zakladki:zmien-folder', stara, nowa),
    zakladkiImportujPlik: () => ipcRenderer.invoke('zakladki:importuj-plik'),
    zakladkiEksportujPlik: () => ipcRenderer.invoke('zakladki:eksportuj-plik'),

    // Widzety pulpitu
    pulpitPogoda: (miasto) => ipcRenderer.invoke('pulpit:pogoda', miasto),
    pulpitPoczta: (adres) => ipcRenderer.invoke('pulpit:poczta', adres),
    pulpitKalendarz: (adres) => ipcRenderer.invoke('pulpit:kalendarz', adres),
    koszSpis: (ile) => ipcRenderer.invoke('karta:kosz-spis', ile),
    koszPrzywroc: (url) => ipcRenderer.invoke('karta:kosz-przywroc', url),

    // Konta uzytkownika i personalizacja
    kontaLista: () => ipcRenderer.invoke('konta:lista'),
    kontaAktywne: () => ipcRenderer.invoke('konta:aktywne'),
    kontaDodaj: (nazwa, barwa) => ipcRenderer.invoke('konta:dodaj', nazwa, barwa),
    kontaZmien: (id, czesc) => ipcRenderer.invoke('konta:zmien', id, czesc),
    kontaUsun: (id) => ipcRenderer.invoke('konta:usun', id),
    kontaPrzelacz: (id) => ipcRenderer.invoke('konta:przelacz', id),
    kontaBarwy: () => ipcRenderer.invoke('konta:barwy'),

    // Uslugi Grupy Danaco
    uslugiSpis: () => ipcRenderer.invoke('uslugi:spis'),
    uslugiStan: () => ipcRenderer.invoke('uslugi:stan'),

    // Witryny zainstalowane jako aplikacje
    aplikacjeLista: () => ipcRenderer.invoke('aplikacje:lista'),
    aplikacjeZainstaluj: (wpis) => ipcRenderer.invoke('aplikacje:zainstaluj', wpis),
    aplikacjeUsun: (id) => ipcRenderer.invoke('aplikacje:usun', id),
    aplikacjeUruchom: (id) => ipcRenderer.invoke('aplikacje:uruchom', id),

    // Pobierania
    pobieraniaLista: () => ipcRenderer.invoke('pobierania:lista'),
    pobieraniaPauza: (id) => ipcRenderer.invoke('pobierania:pauza', id),
    pobieraniaWznow: (id) => ipcRenderer.invoke('pobierania:wznow', id),
    pobieraniaAnuluj: (id) => ipcRenderer.invoke('pobierania:anuluj', id),
    pobieraniaOtworzFolder: (id) => ipcRenderer.invoke('pobierania:otworz-folder', id),
    pobieraniaOtworzPlik: (id) => ipcRenderer.invoke('pobierania:otworz-plik', id),
    pobieraniaUsun: (id) => ipcRenderer.invoke('pobierania:usun', id),
    pobieraniaWyczysc: () => ipcRenderer.invoke('pobierania:wyczysc'),

    // Rdzen Danaco AI - podglad stanu czterech torow (bez wysylania polecen)
    aiStanPolaczenia: () => ipcRenderer.invoke('ai:stan-polaczenia'),
    aiKonta: () => ipcRenderer.invoke('ai:konta'),
    aiPolacz: () => ipcRenderer.invoke('ai:polacz'),
    aiOdswiezStan: (tor) => ipcRenderer.invoke('ai:stan', tor),

    // Menedzer zadan
    zadaniaSpis: () => ipcRenderer.invoke('zadania:spis'),
    zadaniaUspijKarte: (id) => ipcRenderer.invoke('karta:uspij', id),
    zadaniaPrzelaczKarte: (id) => ipcRenderer.invoke('karta:przelacz', id),
    zadaniaZamknijKarte: (id) => ipcRenderer.invoke('karta:zamknij', id),

    // Dane witryn
    daneWitrynSpis: () => ipcRenderer.invoke('dane-witryn:spis'),
    daneWitrynWyczysc: (domena) => ipcRenderer.invoke('dane-witryn:wyczysc', domena),
    powiekszeniaSpis: () => ipcRenderer.invoke('powiekszenia:spis'),
    powiekszeniaZapomnij: (host) => ipcRenderer.invoke('powiekszenia:zapomnij', host),

    // Certyfikaty (menedzer wyjatkow)
    certLista: () => ipcRenderer.invoke('cert:lista-wyjatkow'),
    certUsun: (host) => ipcRenderer.invoke('cert:usun-wyjatek', host),

    // Ustawienia
    ustawieniaPobierz: () => ipcRenderer.invoke('ustawienia:pobierz'),
    ustawieniaDomyslne: () => ipcRenderer.invoke('ustawienia:domyslne'),
    ustawieniaZapisz: (czesc) => ipcRenderer.invoke('ustawienia:zapisz', czesc),
    wskazKatalog: () => ipcRenderer.invoke('ustawienia:wskaz-katalog'),

    // Rozszerzenia Chrome (menedzer lynx://rozszerzenia)
    rozszLista: () => ipcRenderer.invoke('rozsz:lista'),
    rozszStanWarstwy: () => ipcRenderer.invoke('rozsz:stan-warstwy'),
    rozszWlacz: (sciezka) => ipcRenderer.invoke('rozsz:wlacz', sciezka),
    rozszWylacz: (sciezka) => ipcRenderer.invoke('rozsz:wylacz', sciezka),
    rozszZainstalujZPliku: () => ipcRenderer.invoke('rozsz:zainstaluj-z-pliku'),
    rozszOtworz: (sciezka, rodzaj) => ipcRenderer.invoke('rozsz:otworz', sciezka, rodzaj),
    rozszUsun: (sciezka) => ipcRenderer.invoke('rozsz:usun', sciezka),
    rozszZaladujRozpakowane: () => ipcRenderer.invoke('rozsz:zaladuj-rozpakowane'),

    // Menedzer hasel (lynx://hasla)
    haslaStan: () => ipcRenderer.invoke('hasla:stan'),
    haslaLista: () => ipcRenderer.invoke('hasla:lista'),
    haslaKopiuj: (id) => ipcRenderer.invoke('hasla:kopiuj', id),
    haslaPobierz: (id) => ipcRenderer.invoke('hasla:pobierz', id),
    haslaGeneruj: (dlugosc, opcje) => ipcRenderer.invoke('hasla:generuj', dlugosc, opcje),
    haslaZapisz: (wpis) => ipcRenderer.invoke('hasla:zapisz', wpis),
    haslaUsun: (id) => ipcRenderer.invoke('hasla:usun', id),

    // Grupy kart i przestrzenie robocze
    grupyLista: () => ipcRenderer.invoke('grupy:lista'),
    grupyDodaj: (nazwa, barwa) => ipcRenderer.invoke('grupy:dodaj', nazwa, barwa),
    grupyZmien: (id, czesc) => ipcRenderer.invoke('grupy:zmien', id, czesc),
    grupyUsun: (id) => ipcRenderer.invoke('grupy:usun', id),
    przestrzenieLista: () => ipcRenderer.invoke('przestrzenie:lista'),
    przestrzeniePoprzedniaSesja: () => ipcRenderer.invoke('przestrzenie:poprzednia-sesja'),
    przestrzeniePrzywrocPoprzednia: () => ipcRenderer.invoke('przestrzenie:przywroc-poprzednia'),
    przestrzenieZapisz: (nazwa, opcje) => ipcRenderer.invoke('przestrzenie:zapisz', nazwa, opcje),
    przestrzenieOtworz: (id, opcje) => ipcRenderer.invoke('przestrzenie:otworz', id, opcje),
    przestrzenieUsun: (id) => ipcRenderer.invoke('przestrzenie:usun', id),

    // Notatnik i lista do przeczytania
    notatkiLista: (fraza) => ipcRenderer.invoke('notatki:lista', fraza),
    notatkiDodaj: (wpis) => ipcRenderer.invoke('notatki:dodaj', wpis),
    notatkiZmien: (id, czesc) => ipcRenderer.invoke('notatki:zmien', id, czesc),
    notatkiUsun: (id) => ipcRenderer.invoke('notatki:usun', id),
    notatkiDoPliku: (id) => ipcRenderer.invoke('notatki:do-pliku', id),
    czytanieLista: () => ipcRenderer.invoke('czytanie:lista'),
    czytanieDodaj: (url, tytul) => ipcRenderer.invoke('czytanie:dodaj', url, tytul),
    czytanieOznacz: (id) => ipcRenderer.invoke('czytanie:oznacz', id),
    czytanieUsun: (id) => ipcRenderer.invoke('czytanie:usun', id),

    // Zrzuty ekranu i wydruk do PDF
    zrzutyLista: () => ipcRenderer.invoke('zrzuty:lista'),
    zrzutyWykonaj: (opcje) => ipcRenderer.invoke('zrzuty:wykonaj', opcje),
    zrzutyPdf: () => ipcRenderer.invoke('zrzuty:pdf'),
    zrzutyOtworzFolder: (id) => ipcRenderer.invoke('zrzuty:otworz-folder', id),
    zrzutyOtworzPlik: (id) => ipcRenderer.invoke('zrzuty:otworz-plik', id),
    zrzutyUsun: (id) => ipcRenderer.invoke('zrzuty:usun', id),

    // Tarcza prywatnosci
    tarczaStan: () => ipcRenderer.invoke('tarcza:stan'),
    tarczaPodsumowanie: () => ipcRenderer.invoke('tarcza:podsumowanie'),
    tarczaPrzelaczGlobalnie: () => ipcRenderer.invoke('tarcza:przelacz-globalnie'),
    tarczaDodajDomene: (domena) => ipcRenderer.invoke('tarcza:dodaj-domene', domena),
    tarczaAktualizujListe: (url) => ipcRenderer.invoke('tarcza:aktualizuj-liste', url),
    tarczaUsunZrodlo: () => ipcRenderer.invoke('tarcza:usun-zrodlo'),
    tarczaUsunDomene: (domena) => ipcRenderer.invoke('tarcza:usun-domene', domena),

    // Uprawnienia stron
    uprawnieniaLista: () => ipcRenderer.invoke('uprawnienia:lista'),
    uprawnieniaUstaw: (origin, upr, decyzja) =>
      ipcRenderer.invoke('uprawnienia:ustaw', origin, upr, decyzja),
    uprawnieniaUsun: (klucz) => ipcRenderer.invoke('uprawnienia:usun', klucz),

    // Tryb czytnika
    czytnikOstatni: () => ipcRenderer.invoke('czytnik:ostatni'),

    // Dane przegladania
    wyczyscDaneWitryny: (url) => ipcRenderer.invoke('witryna:wyczysc-dane', url),
    wyczyscWszystko: () => ipcRenderer.invoke('witryna:wyczysc-wszystko'),

    // Przeniesienie pracy na inny komputer (bez hasel i tokenow).
    daneEksportuj: () => ipcRenderer.invoke('dane:eksportuj'),
    daneImportuj: () => ipcRenderer.invoke('dane:importuj'),

    // Wersje skladnikow dla strony lynx://informacje.
    systemWersje: () => ipcRenderer.invoke('system:wersje'),

    // Subskrypcje zdarzen (na zywo)
    naPobierania: (funkcja) => {
      ipcRenderer.on('pobierania:zmiana', (_zd, lista) => funkcja(lista));
    },
    naZakladki: (funkcja) => {
      ipcRenderer.on('zakladki:zmiana', (_zd, lista) => funkcja(lista));
    },
  }));
} else if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  // Agent hasel dla stron WWW. Zyje w izolowanym swiecie preloadu i nie
  // eksponuje zadnego API do swiata strony - skrypty strony go nie widza.
  // Decyzje o zapisie i uzupelnieniu podejmuje proces glowny na podstawie
  // rzeczywistego adresu ramki, nie danych podanych przez strone.
  const PREFIKS = 'danaco-lynx-hasla';

  function znajdzPolaLogowania(obszar = document) {
    const hasloEl = obszar.querySelector('input[type="password"]');
    if (!hasloEl) return null;
    const form = hasloEl.form || obszar;
    // Najblizsze pole tekstowe/email/tel przed haslem to zwykle login.
    let loginEl = null;
    const kandydaci = (form.querySelectorAll
      ? form.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], input:not([type])')
      : []);
    for (const k of kandydaci) loginEl = k; // ostatni przed haslem (heurystyka)
    // Preferuj pole poprzedzajace haslo w kolejnosci DOM.
    for (const k of kandydaci) {
      if (k.compareDocumentPosition(hasloEl) & Node.DOCUMENT_POSITION_FOLLOWING) { loginEl = k; break; }
    }
    return { hasloEl, loginEl, form };
  }

  function usunBanner() {
    const stary = document.getElementById(PREFIKS + '-banner');
    if (stary) stary.remove();
  }

  function pokazBanner(tekst, przyciski) {
    usunBanner();
    const box = document.createElement('div');
    box.id = PREFIKS + '-banner';
    const s = box.style;
    s.setProperty('position', 'fixed');
    s.setProperty('top', '12px');
    s.setProperty('right', '12px');
    s.setProperty('z-index', '2147483647');
    s.setProperty('max-width', '360px');
    s.setProperty('background', '#161d2e');
    s.setProperty('color', '#e8ebf2');
    s.setProperty('border', '1px solid #2a3654');
    s.setProperty('border-left', '3px solid #c9a24b');
    s.setProperty('border-radius', '10px');
    s.setProperty('padding', '12px 14px');
    s.setProperty('font', '13px/1.45 "Segoe UI", system-ui, sans-serif');
    s.setProperty('box-shadow', '0 8px 28px rgba(0,0,0,.45)');

    const p = document.createElement('div');
    p.textContent = tekst;
    p.style.setProperty('margin-bottom', '10px');
    box.appendChild(p);

    const rzad = document.createElement('div');
    rzad.style.setProperty('display', 'flex');
    rzad.style.setProperty('gap', '8px');
    rzad.style.setProperty('justify-content', 'flex-end');
    for (const pr of przyciski) {
      const b = document.createElement('button');
      b.textContent = pr.tekst;
      const bs = b.style;
      bs.setProperty('font', 'inherit');
      bs.setProperty('cursor', 'pointer');
      bs.setProperty('border-radius', '7px');
      bs.setProperty('padding', '6px 12px');
      if (pr.glowny) {
        bs.setProperty('background', '#c9a24b');
        bs.setProperty('color', '#14192a');
        bs.setProperty('border', 'none');
        bs.setProperty('font-weight', '700');
      } else {
        bs.setProperty('background', 'transparent');
        bs.setProperty('color', '#9aa5bd');
        bs.setProperty('border', '1px solid #2a3654');
      }
      b.addEventListener('click', () => { usunBanner(); if (pr.akcja) pr.akcja(); });
      rzad.appendChild(b);
    }
    box.appendChild(rzad);
    (document.body || document.documentElement).appendChild(box);
  }

  // Autouzupelnienie (na swiadomy wybor uzytkownika)
  async function zaproponujAutouzupelnienie() {
    const pola = znajdzPolaLogowania();
    if (!pola) return;
    let info;
    try { info = await ipcRenderer.invoke('hasla:dla-biezacej'); } catch { return; }
    if (!info || !info.wpisy || info.wpisy.length === 0) return;
    // Domena moze miec kilka kont - banner daje przycisk na kazde z nich
    // (do trzech), zamiast milczaco brac pierwsze (audyt 16.09.2026).
    const konta = info.wpisy.slice(0, 3);
    const wypelnij = async (wpis) => {
        let dane;
        try { dane = await ipcRenderer.invoke('hasla:wypelnij', wpis.id); } catch { return; }
        // Proces glowny przy niezgodnosci domen NIE oddaje juz hasla, tylko
        // odpowiada odmowa z flaga - strona pokazuje ostrzezenie.
        if (dane && dane.ostrzezenieDomeny) {
          pokazBanner('UWAGA: zapisane dane pochodza z innej domeny niz biezaca. ' +
            'Nie wypelniono - sprawdz adres strony.', [{ tekst: 'OK', glowny: true }]);
          return;
        }
        if (!dane || !dane.ok) return;
        if (pola.loginEl && dane.login) {
          pola.loginEl.value = dane.login;
          pola.loginEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
        pola.hasloEl.value = dane.haslo;
        pola.hasloEl.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const przyciski = [{ tekst: 'Nie teraz' }].concat(konta.map((wpis, i) => ({
      tekst: konta.length > 1 ? (wpis.login || '(bez loginu)') : 'Wypelnij',
      glowny: i === 0,
      akcja: () => wypelnij(wpis),
    })));
    const opis = konta.length > 1
      ? 'Danaco Lynx: ' + konta.length + ' zapisane konta dla ' + info.domena + ' - ktore wypelnic?'
      : 'Danaco Lynx: wypelnic zapisane dane logowania dla ' + info.domena
        + ' (' + (konta[0].login || '(bez loginu)') + ')?';
    pokazBanner(opis, przyciski);
  }

  // Propozycja zapisu po wyslaniu formularza
  function podepnijZapis() {
    document.addEventListener('submit', (zd) => {
      try {
        const form = zd.target;
        if (!form || !form.querySelector) return;
        const hasloEl = form.querySelector('input[type="password"]');
        if (!hasloEl || !hasloEl.value) return;
        const pola = znajdzPolaLogowania(form);
        const login = pola && pola.loginEl ? pola.loginEl.value : '';
        const haslo = hasloEl.value;
        // Baner w stronie ginal razem z nawigacja po zalogowaniu, wiec pytanie
        // przejmuje powloka. Tutaj tylko odkladamy dane do decyzji - nic nie
        // zostaje zapisane, dopoki uzytkownik nie potwierdzi w powloce.
        ipcRenderer.invoke('hasla:zaproponuj-zapis', { login, haslo }).catch(() => {});
      } catch { /* ignoruj bledy agenta - nie przeszkadzaj stronie */ }
    }, true);
  }

  function start() {
    try { podepnijZapis(); zaproponujAutouzupelnienie(); } catch { /* ignore */ }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
