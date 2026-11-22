// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - preload powloki UI (pasek kart, omnibox, narzedzia, panel AI)
// Jedyny most miedzy rendererem powloki a procesem glownym (contextBridge).
// BEZPIECZENSTWO: contextIsolation=true, nodeIntegration=false; udostepniamy
// wylacznie waska, jawnie zdefiniowana powierzchnie API.
'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

/** Rejestruje nasluch kanalu i zwraca funkcje odpinajaca. */
function nasluch(kanal, funkcja) {
  const opakowanie = (_zd, dane) => funkcja(dane);
  ipcRenderer.on(kanal, opakowanie);
  return () => ipcRenderer.removeListener(kanal, opakowanie);
}

contextBridge.exposeInMainWorld('lynx', {
  // Karty
  nowaKarta: (url, opcje) => ipcRenderer.invoke('karta:nowa', url, opcje),
  zamknijKarte: (id) => ipcRenderer.invoke('karta:zamknij', id),
  zamknijPozostale: (id) => ipcRenderer.invoke('karta:zamknij-pozostale', id),
  zamknijNaPrawo: (id) => ipcRenderer.invoke('karta:zamknij-na-prawo', id),
  zamknijNaLewo: (id) => ipcRenderer.invoke('karta:zamknij-na-lewo', id),
  przesunFokus: (krok) => ipcRenderer.invoke('karta:przesun-fokus', krok),
  zamknijDuplikaty: () => ipcRenderer.invoke('karta:zamknij-duplikaty'),
  przywrocKarte: () => ipcRenderer.invoke('karta:przywroc'),
  duplikujKarte: (id) => ipcRenderer.invoke('karta:duplikuj', id),
  przelaczKarte: (id) => ipcRenderer.invoke('karta:przelacz', id),
  przeniesKarte: (id, indeks) => ipcRenderer.invoke('karta:przenies', id, indeks),
  przypnijKarte: (id) => ipcRenderer.invoke('karta:przypnij', id),
  wyciszKarte: (id) => ipcRenderer.invoke('karta:wycisz', id),
  uspijKarte: (id) => ipcRenderer.invoke('karta:uspij', id),
  grupaKarty: (id, grupa) => ipcRenderer.invoke('karta:grupa', id, grupa),
  nawiguj: (tekst) => ipcRenderer.invoke('karta:nawiguj', tekst),
  wstecz: () => ipcRenderer.invoke('karta:wstecz'),
  dalej: () => ipcRenderer.invoke('karta:dalej'),
  odswiez: () => ipcRenderer.invoke('karta:odswiez'),
  spisNawigacji: () => ipcRenderer.invoke('karta:spis-nawigacji'),
  idzDoWpisuNawigacji: (indeks) => ipcRenderer.invoke('karta:idz-do-wpisu', indeks),
  zatrzymaj: () => ipcRenderer.invoke('karta:zatrzymaj'),
  powiekszenie: (kierunek) => ipcRenderer.invoke('karta:powiekszenie', kierunek),
  podzial: (id) => ipcRenderer.invoke('karta:podzial', id),
  podzialUklad: (uklad) => ipcRenderer.invoke('karta:podzial-uklad', uklad),
  podzialProporcja: (udzial) => ipcRenderer.invoke('karta:podzial-proporcja', udzial),
  podzialZamien: () => ipcRenderer.invoke('karta:podzial-zamien'),
  podzialStrona: (id) => ipcRenderer.invoke('karta:podzial-strona', id),
  nakladka: (czy) => ipcRenderer.invoke('ui:nakladka', czy),
  znajdzOtwarty: (czy) => ipcRenderer.invoke('ui:znajdz-otwarty', czy),
  otworzPlik: () => ipcRenderer.invoke('karta:otworz-plik'),
  // Sciezka upuszczonego pliku: w sandboxie `File.path` juz nie istnieje,
  // wiec droge do dysku daje wylacznie webUtils procesu preload.
  sciezkaUpuszczonego: (plik) => {
    try { return webUtils.getPathForFile(plik) || ''; } catch { return ''; }
  },
  otworzSciezke: (sciezka) => ipcRenderer.invoke('karta:otworz-sciezke', sciezka),
  podzialStan: () => ipcRenderer.invoke('karta:podzial-stan'),
  podzialPrzeciagaj: (wlacz) => ipcRenderer.invoke('karta:podzial-przeciagaj', wlacz),
  naUchwytPodzialu: (funkcja) => nasluch('ui:podzial-uchwyt', funkcja),

  // Narzedzia deweloperskie i konsola strony
  narzedzia: {
    przelacz: (tryb) => ipcRenderer.invoke('narzedzia:przelacz', tryb),
    stan: () => ipcRenderer.invoke('narzedzia:stan'),
    inspekcja: (x, y) => ipcRenderer.invoke('narzedzia:inspekcja', x, y),
  },
  // Uslugi Grupy Danaco: dostepnosc rdzeni i witryn (takze dla przegladu).
  uslugi: {
    spis: () => ipcRenderer.invoke('uslugi:spis'),
    stan: () => ipcRenderer.invoke('uslugi:stan'),
  },

  // Rozszerzenia: powloka pokazuje ich przyciski akcji na pasku narzedzi.
  rozszerzenia: {
    lista: () => ipcRenderer.invoke('rozsz:lista'),
    otworz: (sciezka, rodzaj) => ipcRenderer.invoke('rozsz:otworz', sciezka, rodzaj),
  },
  konta: {
    lista: () => ipcRenderer.invoke('konta:lista'),
    aktywne: () => ipcRenderer.invoke('konta:aktywne'),
    dodaj: (nazwa, barwa) => ipcRenderer.invoke('konta:dodaj', nazwa, barwa),
    zmien: (id, czesc) => ipcRenderer.invoke('konta:zmien', id, czesc),
    usun: (id) => ipcRenderer.invoke('konta:usun', id),
    przelacz: (id) => ipcRenderer.invoke('konta:przelacz', id),
    barwy: () => ipcRenderer.invoke('konta:barwy'),
    naZmiane: (funkcja) => nasluch('ui:konto', funkcja),
  },
  aplikacje: {
    lista: () => ipcRenderer.invoke('aplikacje:lista'),
    zainstaluj: (wpis) => ipcRenderer.invoke('aplikacje:zainstaluj', wpis),
    usun: (id) => ipcRenderer.invoke('aplikacje:usun', id),
    uruchom: (id) => ipcRenderer.invoke('aplikacje:uruchom', id),
  },
  siec: {
    lista: () => ipcRenderer.invoke('siec:lista'),
    podsumowanie: () => ipcRenderer.invoke('siec:podsumowanie'),
    wyczysc: () => ipcRenderer.invoke('siec:wyczysc'),
    emulacja: (tryb) => ipcRenderer.invoke('siec:emulacja', tryb),
  },
  magazynStrony: {
    spis: () => ipcRenderer.invoke('magazyn-strony:spis'),
    usun: (rodzaj, nazwa) => ipcRenderer.invoke('magazyn-strony:usun', rodzaj, nazwa),
  },
  konsola: {
    wykonaj: (kod) => ipcRenderer.invoke('konsola:wykonaj', kod),
    lista: () => ipcRenderer.invoke('konsola:lista'),
    wyczysc: () => ipcRenderer.invoke('konsola:wyczysc'),
    naWpis: (funkcja) => nasluch('ui:konsola', funkcja),
    panel: (wymus) => ipcRenderer.invoke('konsola:panel', wymus),
    stanPanelu: () => ipcRenderer.invoke('konsola:panel-stan'),
    naPanel: (funkcja) => nasluch('ui:konsola-panel', funkcja),
  },
  znajdz: (fraza, opcje) => ipcRenderer.invoke('karta:znajdz', fraza, opcje),
  znajdzKoniec: () => ipcRenderer.invoke('karta:znajdz-koniec'),
  kopiujAdres: () => ipcRenderer.invoke('karta:kopiuj-adres'),
  kopiujTekst: (tekst) => ipcRenderer.invoke('schowek:zapisz', tekst),

  // Panel Danaco AI
  przelaczPanel: (wymus) => ipcRenderer.invoke('panel:przelacz', wymus),
  stanPanelu: () => ipcRenderer.invoke('panel:stan'),

  // Rdzen Danaco AI (cztery tory kont)
  // Gniazdo WS zyje w procesie glownym; renderer steruje przez IPC.
  ai: {
    polecenie: (tekst, opcje) => ipcRenderer.invoke('ai:polecenie', tekst, opcje),
    stop: (tor) => ipcRenderer.invoke('ai:stop', tor),
    stan: (tor) => ipcRenderer.invoke('ai:stan', tor),
    historia: (tor) => ipcRenderer.invoke('ai:historia', tor),
    nowaRozmowa: (tor) => ipcRenderer.invoke('ai:nowa-rozmowa', tor),
    konta: () => ipcRenderer.invoke('ai:konta'),
    polacz: () => ipcRenderer.invoke('ai:polacz'),
    stanPolaczenia: () => ipcRenderer.invoke('ai:stan-polaczenia'),
    kontekstStrony: (rodzaj) => ipcRenderer.invoke('ai:kontekst-strony', rodzaj),
    naZdarzenie: (funkcja) => nasluch('ai:zdarzenie', funkcja),
  },

  // Ustawienia
  pobierzUstawienia: () => ipcRenderer.invoke('ustawienia:pobierz'),
  zapiszUstawienia: (czesc) => ipcRenderer.invoke('ustawienia:zapisz', czesc),

  // Zakladki (pasek + gwiazdka)
  listaZakladek: () => ipcRenderer.invoke('zakladki:lista'),
  przelaczZakladke: () => ipcRenderer.invoke('zakladki:przelacz-aktywna'),
  usunZakladke: (id) => ipcRenderer.invoke('zakladki:usun', id),
  dodajZakladke: (url, tytul) => ipcRenderer.invoke('zakladki:dodaj', url, tytul),
  przesunZakladke: (id, krok) => ipcRenderer.invoke('zakladki:przesun', id, krok),
  favikonaZakladki: (url) => ipcRenderer.invoke('zakladki:favikona', url),

  // Certyfikaty
  listaWyjatkowCert: () => ipcRenderer.invoke('cert:lista-wyjatkow'),

  // Pobierania (odznaka i lista podreczna)
  listaPobieran: () => ipcRenderer.invoke('pobierania:lista'),
  otworzPobranyPlik: (id) => ipcRenderer.invoke('pobierania:otworz-plik', id),
  otworzFolderPobrania: (id) => ipcRenderer.invoke('pobierania:otworz-folder', id),

  // Grupy kart
  grupy: {
    lista: () => ipcRenderer.invoke('grupy:lista'),
    dodaj: (nazwa, barwa) => ipcRenderer.invoke('grupy:dodaj', nazwa, barwa),
    zmien: (id, czesc) => ipcRenderer.invoke('grupy:zmien', id, czesc),
    usun: (id) => ipcRenderer.invoke('grupy:usun', id),
  },

  // Przestrzenie robocze
  przestrzenie: {
    lista: () => ipcRenderer.invoke('przestrzenie:lista'),
    poprzedniaSesja: () => ipcRenderer.invoke('przestrzenie:poprzednia-sesja'),
    przywrocPoprzednia: () => ipcRenderer.invoke('przestrzenie:przywroc-poprzednia'),
    zapisz: (nazwa, opcje) => ipcRenderer.invoke('przestrzenie:zapisz', nazwa, opcje),
    otworz: (id, opcje) => ipcRenderer.invoke('przestrzenie:otworz', id, opcje),
    usun: (id) => ipcRenderer.invoke('przestrzenie:usun', id),
  },

  // Notatki i lista do przeczytania
  notatki: {
    lista: (fraza) => ipcRenderer.invoke('notatki:lista', fraza),
    dodaj: (wpis) => ipcRenderer.invoke('notatki:dodaj', wpis),
    zmien: (id, czesc) => ipcRenderer.invoke('notatki:zmien', id, czesc),
    usun: (id) => ipcRenderer.invoke('notatki:usun', id),
    doCzytania: (url, tytul) => ipcRenderer.invoke('czytanie:dodaj', url, tytul),
    spisCzytania: () => ipcRenderer.invoke('czytanie:lista'),
  },

  // Zrzuty i wydruk
  zrzuty: {
    wykonaj: (opcje) => ipcRenderer.invoke('zrzuty:wykonaj', opcje),
    pdf: () => ipcRenderer.invoke('zrzuty:pdf'),
    zapiszStrone: (sciezka) => ipcRenderer.invoke('strona:zapisz', sciezka || ''),
    lista: () => ipcRenderer.invoke('zrzuty:lista'),
  },

  // Tarcza prywatnosci
  tarcza: {
    podsumowanie: () => ipcRenderer.invoke('tarcza:podsumowanie'),
    przelaczWitryne: () => ipcRenderer.invoke('tarcza:przelacz-witryne'),
    przelaczGlobalnie: () => ipcRenderer.invoke('tarcza:przelacz-globalnie'),
    stan: () => ipcRenderer.invoke('tarcza:stan'),
    aktualizujListe: (url) => ipcRenderer.invoke('tarcza:aktualizuj-liste', url),
    usunZrodlo: () => ipcRenderer.invoke('tarcza:usun-zrodlo'),
  },

  mieszanaTresc: () => ipcRenderer.invoke('strona:mieszana-tresc'),

  // Menedzer zadan (procesy, pamiec, procesor)
  zadania: { spis: () => ipcRenderer.invoke('zadania:spis') },

  // Spis danych witryn (ciasteczka, magazyny)
  daneWitryn: {
    spis: () => ipcRenderer.invoke('dane-witryn:spis'),
    wyczysc: (domena) => ipcRenderer.invoke('dane-witryn:wyczysc', domena),
  },

  // Uprawnienia stron
  uprawnienia: {
    lista: () => ipcRenderer.invoke('uprawnienia:lista'),
    rozstrzygnij: (klucz, zgoda, zapamietaj) =>
      ipcRenderer.invoke('uprawnienia:rozstrzygnij', klucz, zgoda, zapamietaj),
    usun: (klucz) => ipcRenderer.invoke('uprawnienia:usun', klucz),
  },

  // Propozycja zapisu hasla (pytanie pokazuje powloka)
  hasla: {
    zapiszPropozycje: () => ipcRenderer.invoke('hasla:propozycja-zapisz'),
    odrzucPropozycje: () => ipcRenderer.invoke('hasla:propozycja-odrzuc'),
  },

  // Dane witryny
  wyczyscDaneWitryny: (url) => ipcRenderer.invoke('witryna:wyczysc-dane', url),

  // Omnibox
  podpowiedzi: (fraza) => ipcRenderer.invoke('omnibox:podpowiedzi', fraza),

  // Subskrypcje zdarzen z procesu glownego
  naKarty: (funkcja) => nasluch('ui:karty', funkcja),
  naGrupy: (funkcja) => nasluch('ui:grupy-zmiana', funkcja),
  naPanel: (funkcja) => nasluch('ui:panel', funkcja),
  naPelnyEkran: (funkcja) => nasluch('ui:pelny-ekran', funkcja),
  naZakladki: (funkcja) => nasluch('zakladki:zmiana', funkcja),
  naUstawienia: (funkcja) => nasluch('ui:ustawienia-zmiana', funkcja),
  naPobierania: (funkcja) => nasluch('pobierania:zmiana', funkcja),
  naZnaleziono: (funkcja) => nasluch('ui:znaleziono', funkcja),
  naPowiadomienie: (funkcja) => nasluch('ui:powiadomienie', funkcja),
  naUprawnienie: (funkcja) => nasluch('ui:uprawnienie', funkcja),
  naPropozycjeHasla: (funkcja) => nasluch('ui:propozycja-hasla', funkcja),
  naZlecenieAI: (funkcja) => nasluch('ui:zlecenie-ai', funkcja),

  // Polecenia z menu aplikacji kierowane do powloki.
  naOtworzZnajdz: (funkcja) => nasluch('ui:otworz-znajdz', funkcja),
  naOtworzPalete: (funkcja) => nasluch('ui:otworz-palete', funkcja),
  naOtworzKarty: (funkcja) => nasluch('ui:otworz-karty', funkcja),
  naFokusAdres: (funkcja) => nasluch('ui:fokus-adres', funkcja),
});
