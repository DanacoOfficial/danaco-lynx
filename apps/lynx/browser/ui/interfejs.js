// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - logika powloki UI (renderer).
// Pasek kart, omnibox z podpowiedziami, pasek zakladek, warstwy podreczne,
// pasek znajdowania, paleta polecen i panel Danaco AI.
// Komunikacja z procesem glownym wylacznie przez window.lynx (preload.js).
import { PanelAI } from './moduly/panel-ai.js';
import { Paleta } from './moduly/paleta.js';
import { ustawIkony, ustawIkone } from './ikony.js';
import { inicjuj as inicjujPowiadomienia, pokaz as powiadom } from './moduly/powiadomienia.js';
import { pasuje } from './moduly/dopasowanie.js';

const el = (id) => document.getElementById(id);

// Referencje DOM
const listaKart = el('lista-kart');
const poleAdresu = el('pole-adresu');
const klodka = el('klodka');
const gwiazdka = el('przycisk-gwiazdka');
const wierszZakladek = el('wiersz-zakladek');
const menuPodreczne = el('menu-podreczne');
const podpowiedzi = el('podpowiedzi');
const przyciskWstecz = el('przycisk-wstecz');
const przyciskDalej = el('przycisk-dalej');
const panelAI = el('panel-ai');
const znacznikPowiekszenia = el('znacznik-powiekszenia');
const paskiZnajdz = el('pasek-znajdz');
/** Ile plikow naraz otwiera upuszczenie na pasek - reszta to pomylka. */
const LIMIT_UPUSZCZONYCH = 5;
/** Najkrotszy odstep miedzy przeskokami kart kolkiem myszy (ms). */
const ODSTEP_KOLKA_MS = 120;

let adresMaFokus = false;
let karty = [];
let kartaAktywna = null;
let wybranaPodpowiedz = -1;
let podpowiedziPozycje = [];
/** Czy rejestr grup byl juz doczytany dla biezacego stanu kart. */
let doczytanoGrupy = false;
/** Grupy kart: id -> {nazwa, barwa}. Odswiezane po kazdej zmianie. */
let grupy = new Map();

/** Token barwy grupy - te same nazwy, co w grupy.js po stronie procesu glownego. */
const BARWY_GRUP = {
  granat: 'var(--dn-granat-400)',
  zloto: 'var(--dn-zloto-500)',
  sukces: 'var(--dn-sukces)',
  ostrzezenie: 'var(--dn-ostrz)',
  blad: 'var(--dn-blad)',
  info: 'var(--dn-info)',
};

async function odswiezGrupy() {
  const lista = await window.lynx.grupy.lista();
  grupy = new Map(lista.map((g) => [g.id, g]));
  return grupy;
}

inicjujPowiadomienia(el('powiadomienia'));

// PASEK KART
// Podpis opisuje wszystko, co wezel karty pokazuje - rozny podpis znaczy, ze
// wezel trzeba zbudowac od nowa.
let ukladKart = '';
const podpisyKart = new Map();

function podpisKarty(karta) {
  const grupa = karta.grupa ? grupy.get(karta.grupa) : null;
  return [karta.aktywna, karta.przypieta, karta.uspiona, karta.prywatna, karta.laduje,
    karta.favikona, karta.gra, karta.wyciszona, karta.tytul, karta.url, karta.grupa,
    grupa ? grupa.nazwa : '', grupa ? grupa.barwa : ''].join('\u0001');
}

function budujWezelKarty(karta) {
  const wezel = document.createElement('div');
  wezel.className = 'karta';
  wezel.classList.toggle('aktywna', karta.aktywna);
  wezel.classList.toggle('przypieta', karta.przypieta);
  wezel.classList.toggle('uspiona', karta.uspiona);
  wezel.classList.toggle('prywatna', karta.prywatna);
  wezel.setAttribute('role', 'tab');
  wezel.setAttribute('aria-selected', String(karta.aktywna));
  // Wzorzec tablist: fokus dostaje karta aktywna, po reszcie chodza strzalki.
  // Bez tego pasek mial role ARIA, ale nie dalo sie po nim chodzic klawiatura
  // (audyt 16.09.2026).
  wezel.tabIndex = karta.aktywna ? 0 : -1;
  wezel.draggable = true;
  wezel.dataset.id = String(karta.id);
  wezel.title = karta.url || karta.tytul;
  const grupa = karta.grupa ? grupy.get(karta.grupa) : null;
  if (grupa) {
    wezel.dataset.grupa = karta.grupa;
    wezel.style.setProperty('--barwa-grupy', BARWY_GRUP[grupa.barwa] || BARWY_GRUP.granat);
    wezel.title = grupa.nazwa + ' — ' + (karta.url || karta.tytul);
    const kropka = document.createElement('span');
    kropka.className = 'kropka-grupy';
    wezel.appendChild(kropka);
  }

  if (karta.laduje) {
    const wskaznik = document.createElement('span');
    wskaznik.className = 'wskaznik-ladowania';
    wezel.appendChild(wskaznik);
  } else if (karta.favikona) {
    const ikona = document.createElement('img');
    ikona.className = 'favikona';
    ikona.src = karta.favikona;
    ikona.alt = '';
    // Favikona z sieci bywa niedostepna - wtedy po prostu znika.
    ikona.addEventListener('error', () => ikona.remove());
    wezel.appendChild(ikona);
  }

  if (karta.gra || karta.wyciszona) {
    const glosnik = document.createElement('span');
    glosnik.className = 'glosnik' + (karta.wyciszona ? ' wyciszony' : '');
    glosnik.title = karta.wyciszona ? 'Karta wyciszona' : 'Karta odtwarza dźwięk';
    glosnik.addEventListener('click', (zd) => {
      zd.stopPropagation();
      window.lynx.wyciszKarte(karta.id);
    });
    wezel.appendChild(glosnik);
  }

  const tytul = document.createElement('span');
  tytul.className = 'tytul';
  tytul.textContent = karta.tytul;
  wezel.appendChild(tytul);

  if (!karta.przypieta) {
    const zamknij = document.createElement('button');
    zamknij.className = 'zamknij';
    zamknij.title = 'Zamknij kartę';
    zamknij.setAttribute('aria-label', 'Zamknij kartę ' + karta.tytul);
    zamknij.addEventListener('click', (zd) => {
      zd.stopPropagation();
      window.lynx.zamknijKarte(karta.id);
    });
    wezel.appendChild(zamknij);
  }

  wezel.addEventListener('click', () => window.lynx.przelaczKarte(karta.id));
  wezel.addEventListener('keydown', (zd) => {
    const kroki = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (zd.key === 'Enter' || zd.key === ' ') {
      zd.preventDefault();
      window.lynx.przelaczKarte(karta.id);
      return;
    }
    if (zd.key === 'Delete' && !karta.przypieta) {
      zd.preventDefault();
      window.lynx.zamknijKarte(karta.id);
      return;
    }
    const krok = kroki[zd.key];
    if (!krok && zd.key !== 'Home' && zd.key !== 'End') return;
    zd.preventDefault();
    const biezace = karty;
    const indeks = biezace.findIndex((k) => k.id === karta.id);
    const cel = zd.key === 'Home' ? 0
      : zd.key === 'End' ? biezace.length - 1
      : Math.min(biezace.length - 1, Math.max(0, indeks + krok));
    const sasiad = listaKart.children[cel];
    if (sasiad && biezace[cel]) { sasiad.focus(); window.lynx.przelaczKarte(biezace[cel].id); }
  });
  // Srodkowy przycisk myszy zamyka karte - zwyczaj przegladarek.
  wezel.addEventListener('auxclick', (zd) => {
    if (zd.button === 1 && !karta.przypieta) window.lynx.zamknijKarte(karta.id);
  });
  wezel.addEventListener('contextmenu', (zd) => {
    zd.preventDefault();
    menuKarty(karta, zd.clientX, zd.clientY);
  });
  wezel.addEventListener('dragstart', (zd) => {
    zd.dataTransfer.setData('text/plain', String(karta.id));
  });
  wezel.addEventListener('dragover', (zd) => zd.preventDefault());
  wezel.addEventListener('drop', (zd) => {
    zd.preventDefault();
    const zrodlo = Number(zd.dataTransfer.getData('text/plain'));
    const docelowy = karty.findIndex((k) => k.id === karta.id);
    if (zrodlo && docelowy >= 0) window.lynx.przeniesKarte(zrodlo, docelowy);
  });
  return wezel;
}

function renderujKarty(lista) {
  karty = lista;
  kartaAktywna = lista.find((k) => k.aktywna) || null;

  // Karta moze wskazywac grupe zalozona po ostatnim odswiezeniu rejestru
  // (albo w innym oknie). Doczytujemy rejestr i rysujemy ponownie.
  // Karta moze wskazywac grupe z innego okna albo zalozona po ostatnim
  // odswiezeniu. Doczytujemy rejestr RAZ na stan - grupa usunieta z rejestru
  // nie moze wciagnac powloki w nieskonczone przerysowanie (awaria 17.09.2026).
  if (!doczytanoGrupy && lista.some((k) => k.grupa && !grupy.has(k.grupa))) {
    doczytanoGrupy = true;
    odswiezGrupy().then(() => renderujKarty(lista));
    return;
  }
  doczytanoGrupy = false;

  // Zwinieta grupa zajmuje w pasku jeden zetonik zamiast wszystkich kart -
  // przy kilkunastu sprawach naraz to jedyny sposob, zeby pasek byl czytelny.
  // Karta aktywna zostaje widoczna, zeby operator nie zgubil miejsca pracy.
  const zwiniete = new Set([...grupy.values()].filter((g) => g.zwinieta).map((g) => g.id));
  const zetonyGrup = new Set();
  const pozycje = [];

  for (const karta of lista) {
    if (karta.grupa && zwiniete.has(karta.grupa) && !karta.aktywna) {
      if (zetonyGrup.has(karta.grupa)) continue;
      zetonyGrup.add(karta.grupa);
      pozycje.push({ grupa: karta.grupa });
      continue;
    }
    pozycje.push({ karta });
  }

  // Pasek budujemy od zera wylacznie przy zmianie zestawu albo kolejnosci
  // pozycji. Przy zwyklej zmianie stanu (tytul, ladowanie, dzwiek) podmieniamy
  // pojedyncze wezly - pelne czyszczenie przy kazdym zdarzeniu gubilo fokus
  // i odtwarzalo komplet nasluchow (audyt 17.09.2026).
  const sekwencja = pozycje.map((p) => (p.grupa ? 'g' + p.grupa : 'k' + p.karta.id)).join(',');
  if (sekwencja !== ukladKart) {
    listaKart.textContent = '';
    podpisyKart.clear();
    ukladKart = sekwencja;
  }

  pozycje.forEach((p, i) => {
    const stary = listaKart.children[i] || null;
    if (p.grupa) {
      const zeton = zetonGrupy(p.grupa, lista);
      if (stary) listaKart.replaceChild(zeton, stary);
      else listaKart.appendChild(zeton);
      return;
    }
    const podpis = podpisKarty(p.karta);
    if (stary && podpisyKart.get(p.karta.id) === podpis) return;
    podpisyKart.set(p.karta.id, podpis);
    const wezel = budujWezelKarty(p.karta);
    if (stary) listaKart.replaceChild(wezel, stary);
    else listaKart.appendChild(wezel);
    // Aktywna karta ma byc widoczna takze wtedy, gdy pasek sie przewinal.
    if (p.karta.aktywna && typeof wezel.scrollIntoView === 'function') {
      wezel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });

  if (kartaAktywna) aktualizujPasekAdresu(kartaAktywna);
}

/**
 * Strona jako odsylacz Markdown: [tytul](adres). Nawiasy kwadratowe w tytule
 * rozbijaja skladnie, wiec zamieniamy je na odstep.
 */
/**
 * Wszystkie otwarte karty jako lista odsylaczy Markdown. Karty prywatne
 * zostaja poza lista: ich adresy nie maja prawa wyjechac w schowku razem
 * ze zwyklymi. Kolejnosc jest ta sama, co na pasku.
 */
function spisKartMarkdown(lista) {
  return lista
    .filter((k) => !k.prywatna && k.url)
    .map((k) => '- ' + odsylaczMarkdown(k.tytul, k.url))
    .join('\n');
}

function odsylaczMarkdown(tytul, url) {
  // Biale znaki sklejamy w pojedyncza spacje: tytul z lamaniem wiersza
  // rozbilby liste odsylaczy na dwa punkty.
  const nazwa = String(tytul || url || '').replace(/[[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return '[' + nazwa + '](' + String(url || '') + ')';
}

/**
 * Zetonik zwinietej grupy: nazwa, barwa i liczba kart. Klikniecie rozwija.
 */
function zetonGrupy(idGrupy, lista) {
  const grupa = grupy.get(idGrupy) || { nazwa: 'Grupa', barwa: 'granat' };
  const ile = lista.filter((k) => k.grupa === idGrupy).length;
  const wezel = document.createElement('button');
  wezel.className = 'zeton-grupy';
  wezel.dataset.grupa = String(idGrupy);
  wezel.style.borderColor = BARWY_GRUP[grupa.barwa] || BARWY_GRUP.granat;
  wezel.textContent = grupa.nazwa + ' (' + ile + ')';
  wezel.title = 'Rozwiń grupę ' + grupa.nazwa;
  wezel.addEventListener('click', async () => {
    await window.lynx.grupy.zmien(idGrupy, { zwinieta: false });
    await odswiezGrupy();
    renderujKarty(karty);
  });
  return wezel;
}

/** Menu podreczne karty (prawy przycisk myszy). */
function menuKarty(karta, x, y) {
  const pozycje = [
    { nazwa: karta.przypieta ? 'Odepnij kartę' : 'Przypnij kartę',
      akcja: () => window.lynx.przypnijKarte(karta.id) },
    { nazwa: 'Duplikuj kartę', akcja: () => window.lynx.duplikujKarte(karta.id) },
    { nazwa: 'Kopiuj adres karty', akcja: async () => {
      await window.lynx.kopiujTekst(karta.url || '');
      powiadom('Skopiowano adres karty');
    } },
    { nazwa: 'Kopiuj kartę jako odsyłacz', akcja: async () => {
      await window.lynx.kopiujTekst(odsylaczMarkdown(karta.tytul, karta.url));
      powiadom('Skopiowano odsyłacz do strony');
    } },
    { nazwa: karta.wyciszona ? 'Wyłącz wyciszenie' : 'Wycisz kartę',
      akcja: () => window.lynx.wyciszKarte(karta.id) },
    { nazwa: 'Uśpij kartę', akcja: () => window.lynx.uspijKarte(karta.id) },
    { nazwa: 'Widok dzielony z tą kartą', akcja: () => window.lynx.podzial(karta.id) },
    { rozdzielnik: true },
    ...[...grupy.values()].map((g) => ({
      nazwa: (karta.grupa === g.id ? '\u2713 ' : '') + 'Grupa: ' + g.nazwa,
      akcja: () => przypiszDoGrupy(karta, g.id),
    })),
    { nazwa: 'Nowa grupa z tej karty…', akcja: () => nowaGrupaZKarty(karta) },
    ...(karta.grupa ? [
      { nazwa: 'Usuń z grupy', akcja: () => przypiszDoGrupy(karta, null) },
      { nazwa: 'Zmień nazwę grupy…', akcja: () => zmienNazweGrupy(karta.grupa) },
      { nazwa: 'Zmień barwę grupy', akcja: () => zmienBarweGrupy(karta.grupa) },
      { nazwa: (grupy.get(karta.grupa) || {}).zwinieta ? 'Rozwiń grupę' : 'Zwiń grupę',
        akcja: async () => {
          const teraz = (grupy.get(karta.grupa) || {}).zwinieta === true;
          await window.lynx.grupy.zmien(karta.grupa, { zwinieta: !teraz });
          await odswiezGrupy();
          renderujKarty(karty);
        } },
      { nazwa: 'Zamknij karty tej grupy', akcja: () => zamknijGrupe(karta.grupa) },
      { nazwa: 'Rozwiąż grupę', akcja: () => rozwiazGrupe(karta.grupa) },
    ] : []),
    { rozdzielnik: true },
    { nazwa: 'Zamknij pozostałe', akcja: () => window.lynx.zamknijPozostale(karta.id) },
    { nazwa: 'Zamknij karty na lewo', akcja: () => window.lynx.zamknijNaLewo(karta.id) },
    { nazwa: 'Zamknij karty na prawo', akcja: () => window.lynx.zamknijNaPrawo(karta.id) },
    { nazwa: 'Zamknij duplikaty', akcja: async () => {
      const ile = await window.lynx.zamknijDuplikaty();
      powiadom(ile ? 'Zamknięto duplikatów: ' + ile : 'Brak duplikatów do zamknięcia');
    } },
  ];
  pokazMenuKontekstowe(pozycje, x, y);
}

async function przypiszDoGrupy(karta, idGrupy) {
  await window.lynx.grupaKarty(karta.id, idGrupy);
  const g = idGrupy ? grupy.get(idGrupy) : null;
  powiadom(g ? 'Karta w grupie „' + g.nazwa + '".' : 'Karta poza grupami.');
}

/** Zaklada grupe i od razu wklada do niej wskazana karte. */
async function nowaGrupaZKarty(karta) {
  const nazwa = await zapytajOTekst('Nazwa nowej grupy', karta.tytul.slice(0, 40));
  if (!nazwa) return;
  // Barwy dobieramy po kolei z palety, zeby kolejne grupy same sie rozroznialy.
  const klucze = Object.keys(BARWY_GRUP);
  const barwa = klucze[grupy.size % klucze.length];
  const grupa = await window.lynx.grupy.dodaj(nazwa, barwa);
  await odswiezGrupy();
  await window.lynx.grupaKarty(karta.id, grupa.id);
  powiadom('Założono grupę „' + grupa.nazwa + '".', 'sukces');
}

/** Zmiana nazwy grupy - grupy dotad nie mialy zadnego menedzera. */
async function zmienNazweGrupy(idGrupy) {
  const grupa = grupy.get(idGrupy);
  if (!grupa) return;
  const nazwa = await zapytajOTekst('Nowa nazwa grupy', grupa.nazwa);
  if (!nazwa) return;
  await window.lynx.grupy.zmien(idGrupy, { nazwa });
  await odswiezGrupy();
  renderujKarty(karty);
  powiadom('Grupa nazywa się teraz „' + nazwa + '".', 'sukces');
}

/** Kolejna barwa z palety - bez osobnego okna wyboru. */
async function zmienBarweGrupy(idGrupy) {
  const grupa = grupy.get(idGrupy);
  if (!grupa) return;
  const klucze = Object.keys(BARWY_GRUP);
  const nastepna = klucze[(klucze.indexOf(grupa.barwa) + 1) % klucze.length];
  await window.lynx.grupy.zmien(idGrupy, { barwa: nastepna });
  await odswiezGrupy();
  renderujKarty(karty);
  powiadom('Barwa grupy: ' + nastepna);
}

/** Zamyka wszystkie karty grupy (przypiete zostaja - tak jak wszedzie indziej). */
async function zamknijGrupe(idGrupy) {
  const doZamkniecia = karty.filter((k) => k.grupa === idGrupy && !k.przypieta);
  for (const k of doZamkniecia) await window.lynx.zamknijKarte(k.id);
  powiadom('Zamknięto kart: ' + doZamkniecia.length);
}

/** Rozwiazuje grupe: karty zostaja, tracą tylko przynaleznosc. */
async function rozwiazGrupe(idGrupy) {
  const grupa = grupy.get(idGrupy);
  for (const k of karty.filter((x) => x.grupa === idGrupy)) {
    await window.lynx.grupaKarty(k.id, null);
  }
  await window.lynx.grupy.usun(idGrupy);
  await odswiezGrupy();
  renderujKarty(karty);
  powiadom('Rozwiązano grupę' + (grupa ? ' „' + grupa.nazwa + '"' : '') + '.');
}

/**
 * Pytanie o tekst w powloce. Okna `prompt()` sa w Electronie wylaczone,
 * wiec budujemy wlasna nakladke na tych samych stylach, co paleta polecen.
 */
function zapytajOTekst(etykieta, wartoscPoczatkowa) {
  return new Promise((rozwiaz) => {
    const nakladka = document.createElement('div');
    nakladka.className = 'nakladka';

    const okno = document.createElement('div');
    okno.id = 'paleta';
    okno.setAttribute('role', 'dialog');
    okno.setAttribute('aria-label', etykieta);

    const pole = document.createElement('input');
    pole.id = 'paleta-pole';
    pole.type = 'text';
    pole.placeholder = etykieta;
    pole.value = wartoscPoczatkowa || '';

    const stopka = document.createElement('footer');
    stopka.className = 'drobne';
    stopka.textContent = 'Enter — zatwierdź · Esc — anuluj';

    okno.append(pole, stopka);
    nakladka.appendChild(okno);
    document.body.appendChild(nakladka);
    pole.focus();
    pole.select();

    const zamknij = (wynik) => { nakladka.remove(); rozwiaz(wynik); };
    pole.addEventListener('keydown', (zd) => {
      if (zd.key === 'Enter') zamknij(pole.value.trim() || null);
      if (zd.key === 'Escape') zamknij(null);
    });
    nakladka.addEventListener('click', (zd) => { if (zd.target === nakladka) zamknij(null); });
  });
}

/** Rysuje jednorazowe menu kontekstowe w podanym punkcie. */
function pokazMenuKontekstowe(pozycje, x, y) {
  const stare = document.getElementById('menu-kontekstowe');
  if (stare) stare.remove();

  const menu = document.createElement('div');
  menu.id = 'menu-kontekstowe';
  menu.className = 'popover';
  menu.style.left = Math.min(x, window.innerWidth - 280) + 'px';
  menu.style.top = y + 'px';
  menu.style.padding = 'var(--dn-od-2)';
  menu.style.minWidth = '240px';

  for (const p of pozycje) {
    if (p.rozdzielnik) {
      const hr = document.createElement('hr');
      hr.style.border = '0';
      hr.style.borderTop = '1px solid var(--dn-obrys-subtelny)';
      hr.style.margin = 'var(--dn-od-1) 0';
      menu.appendChild(hr);
      continue;
    }
    const przycisk = document.createElement('button');
    przycisk.textContent = p.nazwa;
    przycisk.style.display = 'block';
    przycisk.style.width = '100%';
    przycisk.style.textAlign = 'left';
    przycisk.style.padding = 'var(--dn-od-2) var(--dn-od-3)';
    przycisk.style.fontSize = 'var(--dn-fs-sm)';
    przycisk.addEventListener('click', () => { menu.remove(); p.akcja(); });
    menu.appendChild(przycisk);
  }
  document.body.appendChild(menu);
  setTimeout(() => {
    document.addEventListener('click', () => menu.remove(), { once: true });
  }, 0);
}

function aktualizujPasekAdresu(karta) {
  if (!adresMaFokus) {
    const start = karta.url === 'lynx://start/' || karta.url === 'lynx://start';
    poleAdresu.value = start ? '' : karta.url;
  }
  przyciskWstecz.disabled = !karta.mozeWstecz;
  przyciskDalej.disabled = !karta.mozeDalej;

  const opisy = {
    bezpieczna: 'Połączenie szyfrowane (HTTPS), certyfikat prawidłowy',
    ostrzezenie: 'HTTPS z ręcznym wyjątkiem certyfikatu albo treścią mieszaną '
      + '(obrazy, czcionki po http) — zachowaj ostrożność',
    niebezpieczna: 'Połączenie nieszyfrowane albo strona HTTPS wczytująca '
      + 'skrypty po http — szczegóły poniżej',
    lokalna: 'Strona wewnętrzna Danaco Lynx',
    nieznana: 'Stan połączenia nieznany',
  };
  klodka.className = 'klodka-' + (karta.bezpieczenstwo || 'nieznana');
  ustawIkone(klodka, IKONY_KLODKI[karta.bezpieczenstwo] || IKONY_KLODKI.nieznana);
  klodka.title = opisy[karta.bezpieczenstwo] || opisy.nieznana;
  // Czytnik ekranu ma slyszec stan polaczenia, nie sama nazwe przycisku.
  klodka.setAttribute('aria-label', 'Informacje o stronie: ' + klodka.title);

  const jestZakladka = Boolean(karta.zakladka);
  gwiazdka.classList.toggle('aktywna', jestZakladka);
  gwiazdka.title = jestZakladka ? 'Usuń z zakładek (Ctrl+D)' : 'Dodaj do zakładek (Ctrl+D)';
  gwiazdka.setAttribute('aria-label', gwiazdka.title);
  gwiazdka.setAttribute('aria-pressed', String(jestZakladka));

  const powiekszenie = Math.round((karta.powiekszenie || 1) * 100);
  znacznikPowiekszenia.textContent = powiekszenie + '%';
  znacznikPowiekszenia.title = 'Powiększenie ' + powiekszenie + '% — kliknięcie wraca do 100%';
  znacznikPowiekszenia.setAttribute('aria-label', znacznikPowiekszenia.title);
  znacznikPowiekszenia.classList.toggle('ukryty', powiekszenie === 100);

  // Tryb czytnika ma sens wylacznie na stronach http(s).
  el('przycisk-czytnik').classList.toggle('ukryty', !/^https?:/i.test(karta.url || ''));
}

window.lynx.naKarty(renderujKarty);
odswiezGrupy();
// Rejestr grup zmienia sie takze poza menu kartowym (strona grup, inne okno) -
// powloka dostaje wtedy nowy spis i przerysowuje pasek.
if (window.lynx.naGrupy) {
  window.lynx.naGrupy((spis) => {
    grupy = new Map((spis || []).map((g) => [g.id, g]));
    if (karty && karty.length) renderujKarty(karty);
  });
}

// ZAKLADKI
gwiazdka.addEventListener('click', () => window.lynx.przelaczZakladke());

function renderujPasekZakladek(lista) {
  wierszZakladek.textContent = '';
  // Bez zakladek pasek znika zamiast pokazywac zachete - proces glowny nie
  // rezerwuje wtedy na niego wiersza (main.js:wysokoscPaska).
  wierszZakladek.classList.toggle('ukryty', !lista || lista.length === 0);
  if (!lista || lista.length === 0) return;

  const guzikZakladki = (z) => {
    const przycisk = document.createElement('button');
    przycisk.className = 'zakladka-pasek';
    // Favikona z tej samej pamieci podrecznej, co karty; gdy jej nie ma,
    // zostaje sam tytul - pasek nie czeka na siec.
    const podpis = document.createElement('span');
    podpis.textContent = skrocTytul(z.tytul || z.url);
    przycisk.appendChild(podpis);
    if (window.lynx.favikonaZakladki && /^https?:/i.test(z.url)) {
      window.lynx.favikonaZakladki(z.url).then((dane) => {
        if (!dane) return;
        const ikona = document.createElement('img');
        ikona.className = 'favikona-zakladki';
        ikona.src = dane;
        ikona.alt = '';
        przycisk.insertBefore(ikona, podpis);
      }).catch(() => { /* brak favikony nie jest bledem */ });
    }
    przycisk.title = z.url;
    przycisk.addEventListener('click', () => window.lynx.nawiguj(z.url));
    przycisk.addEventListener('auxclick', (zd) => {
      if (zd.button === 1) window.lynx.nowaKarta(z.url);
    });
    przycisk.addEventListener('contextmenu', (zd) => {
      zd.preventDefault();
      pokazMenuKontekstowe([
        { nazwa: 'Otwórz w nowej karcie', akcja: () => window.lynx.nowaKarta(z.url) },
        { nazwa: 'Otwórz w widoku dzielonym', akcja: async () => {
          window.lynx.podzial(await window.lynx.nowaKarta(z.url, { wTle: true }));
        } },
        { nazwa: 'Kopiuj adres zakładki', akcja: async () => {
          await window.lynx.kopiujTekst(z.url || '');
          powiadom('Skopiowano adres zakładki');
        } },
        { rozdzielnik: true },
        { nazwa: 'Menedżer zakładek', akcja: () => window.lynx.nowaKarta('lynx://zakladki') },
        { nazwa: 'Usuń zakładkę', akcja: () => window.lynx.usunZakladke(z.id) },
      ], zd.clientX, zd.clientY);
    });
    // Przeciaganie porzadkuje pasek mysza - dotad kolejnosc dalo sie zmienic
    // tylko strzalkami w menedzerze zakladek.
    przycisk.draggable = true;
    przycisk.dataset.zakladka = String(z.id);
    przycisk.addEventListener('dragstart', (zd) => {
      zd.dataTransfer.setData('text/plain', 'zakladka:' + z.id);
    });
    przycisk.addEventListener('dragover', (zd) => zd.preventDefault());
    przycisk.addEventListener('drop', async (zd) => {
      zd.preventDefault();
      const dane = String(zd.dataTransfer.getData('text/plain') || '');
      if (!dane.startsWith('zakladka:')) return;
      const zrodlo = Number(dane.slice(9));
      if (!zrodlo || zrodlo === z.id) return;
      const spis = [...wierszZakladek.querySelectorAll('[data-zakladka]')]
        .map((w) => Number(w.dataset.zakladka));
      const skad = spis.indexOf(zrodlo);
      const dokad = spis.indexOf(z.id);
      if (skad < 0 || dokad < 0) return;
      await window.lynx.przesunZakladke(zrodlo, dokad - skad);
    });

    return przycisk;
  };

  // Wpisy bez folderu leza wprost na pasku; folder to jeden przycisk, ktory
  // rozwija swoje zakladki w menu - inaczej pasek wysypywal wszystko naraz
  // i przy kilkudziesieciu zakladkach nie dalo sie z niego korzystac.
  for (const z of lista.filter((x) => !String(x.folder || '').trim())) {
    wierszZakladek.appendChild(guzikZakladki(z));
  }
  const foldery = [...new Set(lista.map((z) => String(z.folder || '').trim()))]
    .filter(Boolean).sort((a, b) => a.localeCompare(b, 'pl'));
  for (const folder of foldery) {
    const wpisy = lista.filter((z) => String(z.folder || '').trim() === folder);
    const przycisk = document.createElement('button');
    przycisk.className = 'zakladka-pasek folder-pasek';
    przycisk.textContent = skrocTytul(folder) + ' (' + wpisy.length + ')';
    przycisk.title = folder + ' — ' + wpisy.length + ' zakładek';
    const rozwin = (zd) => {
      const prostokat = przycisk.getBoundingClientRect();
      pokazMenuKontekstowe(wpisy.map((z) => ({
        nazwa: skrocTytul(z.tytul || z.url),
        akcja: () => window.lynx.nawiguj(z.url),
      })).concat([
        { rozdzielnik: true },
        { nazwa: 'Otwórz wszystkie w kartach',
          akcja: () => wpisy.forEach((z) => window.lynx.nowaKarta(z.url)) },
      ]), prostokat.left, prostokat.bottom);
      if (zd) zd.preventDefault();
    };
    przycisk.addEventListener('click', rozwin);
    przycisk.addEventListener('contextmenu', rozwin);
    wierszZakladek.appendChild(przycisk);
  }
}

// Prawy przycisk na pustym miejscu paska zakladek - tam, gdzie operator
// odruchowo szuka "dodaj te strone".
wierszZakladek.addEventListener('contextmenu', (zd) => {
  if (zd.target !== wierszZakladek) return; // menu wpisu ma pierwszenstwo
  zd.preventDefault();
  pokazMenuKontekstowe([
    { nazwa: 'Dodaj tę stronę do zakładek', akcja: async () => {
      if (!kartaAktywna || !kartaAktywna.url) return;
      await window.lynx.dodajZakladke(kartaAktywna.url, kartaAktywna.tytul || kartaAktywna.url);
      powiadom('Dodano zakładkę');
    } },
    { nazwa: 'Menedżer zakładek', akcja: () => window.lynx.nowaKarta('lynx://zakladki') },
    { rozdzielnik: true },
    { nazwa: 'Ukryj pasek zakładek', akcja: () => window.lynx.zapiszUstawienia({ paskaZakladek: false }) },
  ], zd.clientX, zd.clientY);
});

function skrocTytul(tekst) {
  tekst = String(tekst || '');
  return tekst.length > 28 ? tekst.slice(0, 27) + '…' : tekst;
}

window.lynx.naZakladki(renderujPasekZakladek);
window.lynx.listaZakladek().then(renderujPasekZakladek);

// OMNIBOX I PODPOWIEDZI
poleAdresu.addEventListener('focus', () => { adresMaFokus = true; poleAdresu.select(); });
poleAdresu.addEventListener('blur', () => {
  adresMaFokus = false;
  // Opoznienie pozwala kliknac podpowiedz, zanim lista zniknie.
  setTimeout(schowajPodpowiedzi, 150);
});

let timerPodpowiedzi = null;
poleAdresu.addEventListener('input', () => {
  clearTimeout(timerPodpowiedzi);
  timerPodpowiedzi = setTimeout(async () => {
    const fraza = poleAdresu.value.trim();
    if (!fraza) { schowajPodpowiedzi(); return; }
    podpowiedziPozycje = await window.lynx.podpowiedzi(fraza);
    rysujPodpowiedzi();
  }, 110);
});

poleAdresu.addEventListener('keydown', (zd) => {
  if (zd.key === 'ArrowDown' && podpowiedziPozycje.length) {
    zd.preventDefault();
    wybranaPodpowiedz = Math.min(podpowiedziPozycje.length - 1, wybranaPodpowiedz + 1);
    rysujPodpowiedzi();
    return;
  }
  if (zd.key === 'ArrowUp' && podpowiedziPozycje.length) {
    zd.preventDefault();
    wybranaPodpowiedz = Math.max(-1, wybranaPodpowiedz - 1);
    rysujPodpowiedzi();
    return;
  }
  if (zd.key === 'Escape') { schowajPodpowiedzi(); poleAdresu.blur(); return; }
  if (zd.key === 'Enter') {
    const wybor = podpowiedziPozycje[wybranaPodpowiedz];
    const cel = wybor ? wybor.adres : poleAdresu.value.trim();
    if (!cel) return;
    schowajPodpowiedzi();
    idzDoPodpowiedzi(cel);
    poleAdresu.blur();
  }
});

function rysujPodpowiedzi() {
  podpowiedzi.textContent = '';
  if (!podpowiedziPozycje.length) { schowajPodpowiedzi(); return; }
  podpowiedziPozycje.forEach((p, i) => {
    const wezel = document.createElement('div');
    wezel.className = 'podpowiedz' + (i === wybranaPodpowiedz ? ' wybrana' : '');
    wezel.setAttribute('role', 'option');
    // Pole adresu wskazuje wybrana pozycje po identyfikatorze - bez tego
    // czytnik ekranu nie wiedzial, co jest podswietlone strzalkami.
    wezel.id = 'podpowiedz-' + i;
    wezel.setAttribute('aria-selected', String(i === wybranaPodpowiedz));

    const rodzaj = document.createElement('span');
    rodzaj.className = 'rodzaj';
    rodzaj.textContent = p.rodzaj;
    wezel.appendChild(rodzaj);

    const tekst = document.createElement('span');
    tekst.className = 'tekst';
    tekst.textContent = p.tekst;
    wezel.appendChild(tekst);

    const adres = document.createElement('span');
    adres.className = 'adres';
    adres.textContent = p.adres;
    wezel.appendChild(adres);

    wezel.addEventListener('mousedown', (zd) => {
      zd.preventDefault();
      schowajPodpowiedzi();
      idzDoPodpowiedzi(p.adres);
    });
    podpowiedzi.appendChild(wezel);
  });
  podpowiedzi.classList.remove('ukryty');
  poleAdresu.setAttribute('aria-expanded', 'true');
  if (wybranaPodpowiedz >= 0) poleAdresu.setAttribute('aria-activedescendant', 'podpowiedz-' + wybranaPodpowiedz);
  else poleAdresu.removeAttribute('aria-activedescendant');
}

/**
 * Wykonuje podpowiedz: `karta:<id>` przelacza na otwarta karte, reszta jest
 * zwyklym adresem do nawigacji.
 */
function idzDoPodpowiedzi(cel) {
  const karta = /^karta:(\d+)$/.exec(String(cel));
  if (karta) window.lynx.przelaczKarte(Number(karta[1]));
  else window.lynx.nawiguj(cel);
}

function schowajPodpowiedzi() {
  podpowiedzi.classList.add('ukryty');
  poleAdresu.setAttribute('aria-expanded', 'false');
  poleAdresu.removeAttribute('aria-activedescendant');
  podpowiedziPozycje = [];
  wybranaPodpowiedz = -1;
}

// PRZYCISKI PASKA NARZEDZI
el('przycisk-nowa-karta').addEventListener('click', () => window.lynx.nowaKarta('lynx://start'));
// Znacznik powiekszenia jest przyciskiem: klikniecie wraca do 100%, bo tego
// odruchowo probuje operator, gdy strona nagle jest za duza albo za mala.
znacznikPowiekszenia.addEventListener('click', () => window.lynx.powiekszenie(0));

przyciskWstecz.addEventListener('click', () => window.lynx.wstecz());
przyciskDalej.addEventListener('click', () => window.lynx.dalej());

// Prawy przycisk na strzalce otwiera spis nawigacji karty - skok o kilka stron
// wstecz jednym ruchem zamiast serii klikniec.
function menuNawigacji(kierunek) {
  return async (zd) => {
    zd.preventDefault();
    const spis = await window.lynx.spisNawigacji();
    const wpisy = (spis && spis[kierunek]) || [];
    if (!wpisy.length) return;
    pokazMenuKontekstowe(wpisy.map((w) => ({
      nazwa: w.tytul || w.url,
      akcja: () => window.lynx.idzDoWpisuNawigacji(w.indeks),
    })), zd.clientX, zd.clientY);
  };
}
przyciskWstecz.addEventListener('contextmenu', menuNawigacji('wstecz'));
przyciskDalej.addEventListener('contextmenu', menuNawigacji('dalej'));
el('przycisk-odswiez').addEventListener('click', () => window.lynx.odswiez());
el('przycisk-start').addEventListener('click', async () => {
  const u = await window.lynx.pobierzUstawienia();
  window.lynx.nawiguj(u.stronaStartowa || 'lynx://start');
});
// Kolko myszy nad paskiem kart przechodzi miedzy kartami - tak dziala kazda
// inna przegladarka, a pasek i tak nie ma czego przewijac w pionie.
let kolkoKart = 0;
listaKart.addEventListener('wheel', (zd) => {
  zd.preventDefault();
  const teraz = Date.now();
  if (teraz - kolkoKart < ODSTEP_KOLKA_MS) return;
  kolkoKart = teraz;
  window.lynx.przesunFokus((zd.deltaY || zd.deltaX) > 0 ? 1 : -1);
}, { passive: false });

el('przycisk-podzial').addEventListener('click', () => window.lynx.podzial(null));

// Plik upuszczony na pasek powloki otwiera sie w nowej karcie. Obszar strony
// nalezy do samej strony, wiec celem jest pasek - jedyne miejsce powloki,
// ktore widzi upuszczenie.
el('pasek-gorny').addEventListener('dragover', (zd) => {
  if ([...(zd.dataTransfer.types || [])].includes('Files')) zd.preventDefault();
});
el('pasek-gorny').addEventListener('drop', async (zd) => {
  const pliki = [...(zd.dataTransfer.files || [])];
  if (!pliki.length) return;
  zd.preventDefault();
  for (const plik of pliki.slice(0, LIMIT_UPUSZCZONYCH)) {
    const sciezka = window.lynx.sciezkaUpuszczonego(plik);
    if (!sciezka) continue;
    const wynik = await window.lynx.otworzSciezke(sciezka);
    if (!wynik || !wynik.ok) powiadom((wynik && wynik.blad) || 'Nie udało się otworzyć pliku.', 'blad');
  }
});

// Karta upuszczona na uchwyt podzialu staje sie druga strona widoku: przy
// wlaczonym podziale to najkrotsza droga do podmiany strony obok.
el('uchwyt-podzialu').addEventListener('dragover', (zd) => {
  if ([...(zd.dataTransfer.types || [])].includes('text/plain')) zd.preventDefault();
});
el('uchwyt-podzialu').addEventListener('drop', async (zd) => {
  zd.preventDefault();
  const id = Number(zd.dataTransfer.getData('text/plain'));
  if (!id) return;
  const ok = await window.lynx.podzialStrona(id);
  powiadom(ok ? 'Widok dzielony: zmieniono drugą stronę'
    : 'Tej karty nie da się postawić obok niej samej.', ok ? 'sukces' : 'blad');
});

// Uchwyt podzialu: mysz przeciaga proporcje, strzalki zmieniaja ja z klawiatury.
// Polozenie uchwytu podaje proces glowny, bo to on rozklada widoki kart.
const uchwytPodzialu = el('uchwyt-podzialu');
window.lynx.naUchwytPodzialu(({ uchwyt, uklad }) => {
  uchwytPodzialu.classList.toggle('ukryty', !uchwyt);
  uchwytPodzialu.classList.toggle('poziomy', uklad === 'poziom');
  uchwytPodzialu.setAttribute('aria-orientation', uklad === 'poziom' ? 'horizontal' : 'vertical');
  if (!uchwyt) return;
  uchwytPodzialu.style.left = uchwyt.x + 'px';
  uchwytPodzialu.style.top = uchwyt.y + 'px';
  uchwytPodzialu.style.width = uchwyt.width + 'px';
  uchwytPodzialu.style.height = uchwyt.height + 'px';
});
uchwytPodzialu.addEventListener('pointerdown', (zd) => {
  zd.preventDefault();
  uchwytPodzialu.classList.add('ciagniety');
  window.lynx.podzialPrzeciagaj(true);
});
for (const zdarzenie of ['pointerup', 'pointercancel', 'blur']) {
  window.addEventListener(zdarzenie, () => {
    if (!uchwytPodzialu.classList.contains('ciagniety')) return;
    uchwytPodzialu.classList.remove('ciagniety');
    window.lynx.podzialPrzeciagaj(false);
  });
}
uchwytPodzialu.addEventListener('keydown', async (zd) => {
  const krok = { ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 }[zd.key];
  if (krok === undefined) return;
  zd.preventDefault();
  const stan = await window.lynx.podzialStan();
  await window.lynx.podzialProporcja((stan ? stan.proporcja : 0.5) + krok);
});
// Prawy przycisk na ikonie podzialu zmienia uklad (obok siebie / nad soba).
el('przycisk-podzial').addEventListener('contextmenu', async (zd) => {
  zd.preventDefault();
  const uklad = await window.lynx.podzialUklad();
  powiadom('Podział: ' + (uklad === 'poziom' ? 'jeden nad drugim' : 'obok siebie'));
});
el('przycisk-notatki').addEventListener('click', () => window.lynx.nowaKarta('lynx://notatki'));

el('przycisk-czytnik').addEventListener('click', async () => {
  const wynik = await window.lynx.ai.kontekstStrony('strona');
  if (wynik.ok) window.lynx.nowaKarta('lynx://czytnik');
  else powiadom(wynik.blad, 'blad');
});

el('przycisk-zrzut').addEventListener('click', async () => {
  const wynik = await window.lynx.zrzuty.wykonaj({ pelna: true });
  powiadom(wynik.ok ? 'Zapisano zrzut: ' + wynik.wpis.nazwa : wynik.blad,
    wynik.ok ? 'sukces' : 'blad');
});

// WARSTWY PODRECZNE (menu, klodka, tarcza, pobierania, karty)
// Jedna biblioteka ikon zamiast znakow Unicode w HTML: ten sam styl rysunku,
// ten sam rozmiar i ta sama grubosc obrysu na kazdym systemie (na Windows
// czesc znakow wychodzila jako emoji - zgloszenie 17.09.2026).
/** Ikona klodki wedlug stanu polaczenia karty. */
const IKONY_KLODKI = {
  bezpieczna: 'klodka_zamknieta',
  ostrzezenie: 'ostrzezenie',
  niebezpieczna: 'klodka_otwarta',
  lokalna: 'lokalna',
  nieznana: 'nieznana',
};

ustawIkony({
  'przycisk-nowa-karta': 'plus',
  'przycisk-konto': 'konto',
  'przycisk-lista-kart': 'strzalka_dol',
  'przycisk-wstecz': 'wstecz',
  'przycisk-dalej': 'dalej',
  'przycisk-odswiez': 'odswiez',
  'przycisk-start': 'dom',
  'przycisk-czytnik': 'czytnik',
  'przycisk-gwiazdka': 'gwiazdka',
  'przycisk-znajdz': 'szukaj',
  'przycisk-podzial': 'podzial',
  'przycisk-zrzut': 'zrzut',
  'przycisk-notatki': 'olowek',
  'przycisk-pobierania': 'pobieranie',
  'przycisk-tarcza': 'tarcza',
  'przycisk-menu': 'menu',
  'znajdz-poprzedni': 'gora',
  'znajdz-nastepny': 'dol',
  'znajdz-zamknij': 'zamknij',
  'konsola-zamknij': 'zamknij',
  'ai-do-notatki': 'notatka',
  'ai-nowa-rozmowa': 'nowa_rozmowa',
  'ai-zamknij': 'zamknij',
  'ai-mikrofon': 'mikrofon',
  'ai-kontekst': 'kontekst',
});

const warstwy = ['menu-podreczne', 'panel-klodki', 'panel-tarczy', 'panel-pobieran', 'panel-kart'];

// Widoki kart leza NAD powloka, wiec kazde okno podreczne powloki musi na czas
// otwarcia podniesc powloke na wierzch. Zamiast wolac to przy kazdym otwarciu
// z osobna, pilnuje tego obserwator: liczy sie to, co widac w drzewie.
const NAKLADKI = [...warstwy, 'nakladka-palety'];
let nakladkaWidoczna = false;

function czyJakasNakladka() {
  for (const id of NAKLADKI) {
    const w = el(id);
    if (w && !w.classList.contains('ukryty')) return true;
  }
  if (document.getElementById('menu-kontekstowe')) return true;
  const powiadomienia = el('powiadomienia');
  return Boolean(powiadomienia && powiadomienia.children.length);
}

function odswiezNakladke() {
  const teraz = czyJakasNakladka();
  if (teraz === nakladkaWidoczna) return;
  nakladkaWidoczna = teraz;
  window.lynx.nakladka(teraz);
}

new MutationObserver(odswiezNakladke).observe(document.body, {
  subtree: true, childList: true, attributes: true, attributeFilter: ['class'],
});

function przelaczWarstwe(id, kotwica) {
  const cel = el(id);
  const bylUkryty = cel.classList.contains('ukryty');
  for (const w of warstwy) el(w).classList.add('ukryty');
  if (!bylUkryty) return false;
  cel.classList.remove('ukryty');
  if (kotwica) {
    // Okno podreczne wisi pod SWOIM przyciskiem, nie pod paskiem kart: bez
    // tego wyszukiwarka kart wchodzila na omniboks (zgloszenie 17.09.2026).
    // Szerokosc znamy dopiero po pokazaniu, stad kolejnosc.
    const przycisk = kotwica.getBoundingClientRect();
    const pasek = el('pasek-gorny').getBoundingClientRect();
    const szer = cel.offsetWidth || 360;
    const gora = Math.max(przycisk.bottom, pasek.bottom) + 6;
    const lewo = Math.min(Math.max(8, przycisk.right - szer),
      window.innerWidth - szer - 8);
    cel.style.top = gora + 'px';
    cel.style.left = Math.max(8, lewo) + 'px';
    // Po ustawieniu mierzymy jeszcze raz: szerokosc okna podrecznego zalezy
    // od tresci, wiec sam rachunek na oko potrafil wypchnac je poza ekran.
    const po = cel.getBoundingClientRect();
    if (po.right > window.innerWidth - 8) {
      cel.style.left = Math.max(8, window.innerWidth - 8 - po.width) + 'px';
    }
  }
  return true;
}

document.addEventListener('click', (zd) => {
  if (zd.target.closest('.popover') || zd.target.closest('#menu-podreczne')) return;
  for (const w of warstwy) el(w).classList.add('ukryty');
});

el('przycisk-menu').addEventListener('click', (zd) => {
  zd.stopPropagation();
  przelaczWarstwe('menu-podreczne');
});

menuPodreczne.querySelectorAll('button[data-strona]').forEach((b) => {
  b.addEventListener('click', () => {
    menuPodreczne.classList.add('ukryty');
    window.lynx.nowaKarta(b.dataset.strona);
  });
});
menuPodreczne.querySelectorAll('button[data-akcja]').forEach((b) => {
  b.addEventListener('click', async () => {
    menuPodreczne.classList.add('ukryty');
    await wykonajAkcje(b.dataset.akcja);
  });
});

async function wykonajAkcje(nazwa) {
  switch (nazwa) {
    case 'nowa-karta': window.lynx.nowaKarta('lynx://start'); break;
    case 'nowa-karta-prywatna': window.lynx.nowaKarta('lynx://start', { prywatna: true }); break;
    case 'paleta': doczytajPrzestrzenie(); paleta.otworz(); break;
    case 'konsola': await przelaczKonsole(); break;
    case 'zainstaluj-aplikacje': {
      const w = await window.lynx.aplikacje.zainstaluj();
      powiadom(w && w.ok ? 'Zainstalowano aplikację ' + w.nazwa : (w && w.blad) || 'Nie udało się.',
        w && w.ok ? 'sukces' : 'blad');
      break;
    }
    case 'narzedzia': {
      const otwarte = await window.lynx.narzedzia.przelacz('prawo');
      powiadom(otwarte ? 'Narzędzia deweloperskie otwarte' : 'Narzędzia deweloperskie zamknięte');
      break;
    }
    case 'podzial-uklad': {
      const uklad = await window.lynx.podzialUklad();
      powiadom('Podział: ' + (uklad === 'poziom' ? 'jeden nad drugim' : 'obok siebie'));
      break;
    }
    case 'podzial-zamien': {
      const ok = await window.lynx.podzialZamien();
      powiadom(ok ? 'Zamieniono strony podziału' : 'Widok dzielony jest wyłączony',
        ok ? 'sukces' : 'blad');
      break;
    }
    case 'drukuj-pdf': {
      const wynik = await window.lynx.zrzuty.pdf();
      powiadom(wynik.ok ? 'Zapisano PDF: ' + wynik.wpis.nazwa : wynik.blad,
        wynik.ok ? 'sukces' : 'blad');
      break;
    }
    case 'motyw': {
      const ust = await window.lynx.pobierzUstawienia();
      const nastepny = ust.motyw === 'ciemny' ? 'jasny'
        : ust.motyw === 'jasny' ? 'systemowy' : 'ciemny';
      await window.lynx.zapiszUstawienia({ motyw: nastepny });
      powiadom('Motyw: ' + nastepny);
      break;
    }
    default: break;
  }
}

// Klodka: informacje o stronie
klodka.addEventListener('click', async (zd) => {
  zd.stopPropagation();
  if (!przelaczWarstwe('panel-klodki', klodka) || !kartaAktywna) return;
  let host = kartaAktywna.url;
  try {
    const adres = new URL(kartaAktywna.url);
    // Strona wewnetrzna nie ma hosta w potocznym sensie - "start" jako tytul
    // panelu nic nie mowilo (zgloszenie 17.09.2026).
    host = adres.protocol === 'lynx:' ? 'Danaco Lynx' : (adres.host || kartaAktywna.url);
  } catch { /* adres nietypowy - zostaje caly */ }
  el('klodka-host').textContent = host;
  el('klodka-opis').textContent = klodka.title;

  const szczegoly = el('klodka-szczegoly');
  szczegoly.textContent = '';
  const dodaj = (etykieta, wartosc) => {
    const dt = document.createElement('dt');
    dt.textContent = etykieta;
    dt.className = 'drobne';
    const dd = document.createElement('dd');
    dd.textContent = wartosc;
    dd.style.margin = '0 0 var(--dn-od-2)';
    szczegoly.append(dt, dd);
  };
  dodaj('Adres', kartaAktywna.url);
  dodaj('Powiększenie', Math.round((kartaAktywna.powiekszenie || 1) * 100) + '%');
  const tarcza = await window.lynx.tarcza.podsumowanie();
  dodaj('Zablokowane żądania', String(tarcza.razem));

  // Treść mieszana: strona po https, która dociągnęła zasoby po http.
  const mieszana = await window.lynx.mieszanaTresc();
  if (mieszana.aktywne.length) {
    dodaj('Treść mieszana — aktywna', mieszana.aktywne.join(', '));
  }
  if (mieszana.bierne.length) {
    dodaj('Treść mieszana — bierna', mieszana.bierne.join(', '));
  }

  // Decyzje uprawnien tej witryny: widoczne tam, gdzie ich szukamy, i do
  // cofniecia bez wchodzenia na strone menedzera.
  let origin = '';
  try { origin = new URL(kartaAktywna.url).origin; } catch { origin = ''; }
  const zgody = origin
    ? (await window.lynx.uprawnienia.lista()).filter((u) => u.origin === origin)
    : [];
  for (const u of zgody) {
    const dt = document.createElement('dt');
    dt.className = 'drobne';
    dt.textContent = u.etykieta;
    const dd = document.createElement('dd');
    dd.style.margin = '0 0 var(--dn-od-2)';
    dd.textContent = (u.decyzja === 'zgoda' ? 'zgoda' : 'odmowa') + ' · ';
    const cofnij = document.createElement('button');
    cofnij.className = 'drugorzedny';
    cofnij.textContent = 'Cofnij';
    cofnij.title = 'Zdejmij decyzję — strona zapyta ponownie';
    cofnij.addEventListener('click', async () => {
      await window.lynx.uprawnienia.usun(u.klucz);
      powiadom('Zdjęto decyzję: ' + u.etykieta, 'sukces');
      dd.remove(); dt.remove();
    });
    dd.appendChild(cofnij);
    szczegoly.append(dt, dd);
  }
});

el('klodka-uprawnienia').addEventListener('click', () => window.lynx.nowaKarta('lynx://uprawnienia'));
el('klodka-ciasteczka').addEventListener('click', async () => {
  const wynik = await window.lynx.wyczyscDaneWitryny();
  powiadom(wynik.ok ? 'Wyczyszczono dane: ' + wynik.origin : wynik.blad,
    wynik.ok ? 'sukces' : 'blad');
});

// Tarcza prywatnosci
const przyciskTarcza = el('przycisk-tarcza');
przyciskTarcza.addEventListener('click', async (zd) => {
  zd.stopPropagation();
  if (!przelaczWarstwe('panel-tarczy', przyciskTarcza)) return;
  await rysujPanelTarczy();
});

/** Tresc panelu tarczy: podsumowanie, przelacznik i lista domen. */
async function rysujPanelTarczy() {
  const dane = await window.lynx.tarcza.podsumowanie();
  el('tarcza-podsumowanie').textContent = dane.razem
    ? 'Na tej witrynie zablokowano ' + dane.razem + ' żądań.'
    : 'Na tej witrynie nie zablokowano nic.';
  el('tarcza-wlaczona').checked = dane.aktywna;

  const lista = el('tarcza-lista');
  lista.textContent = '';
  for (const d of dane.domeny) {
    const li = document.createElement('li');
    const opis = document.createElement('div');
    opis.className = 'opis';
    opis.textContent = d.domena;
    const ile = document.createElement('span');
    ile.className = 'drobne';
    ile.textContent = String(d.ile);
    li.append(opis, ile);
    lista.appendChild(li);
  }
}
el('tarcza-wlaczona').addEventListener('change', async () => {
  const aktywna = await window.lynx.tarcza.przelaczWitryne();
  // Stan bierzemy z wyniku, nie z klikniecia: przelacznik i panel maja pokazywac
  // to, co naprawde zapisala tarcza.
  el('tarcza-wlaczona').checked = aktywna;
  powiadom(aktywna ? 'Tarcza włączona na tej witrynie.' : 'Tarcza wyłączona na tej witrynie.');
  await rysujPanelTarczy();
});

/** Odznaka tarczy na pasku - liczba zablokowanych zadan biezacej witryny. */
async function odswiezOdznakeTarczy() {
  const dane = await window.lynx.tarcza.podsumowanie();
  const odznaka = el('odznaka-tarcza');
  odznaka.textContent = dane.razem > 99 ? '99+' : String(dane.razem);
  odznaka.classList.toggle('ukryty', dane.razem === 0);
}
setInterval(odswiezOdznakeTarczy, 4000);

// Pobierania (podreczne)
const przyciskPobierania = el('przycisk-pobierania');
przyciskPobierania.addEventListener('click', async (zd) => {
  zd.stopPropagation();
  if (!przelaczWarstwe('panel-pobieran', przyciskPobierania)) return;
  rysujPobierania(await window.lynx.listaPobieran());
});
el('pobierania-pelne').addEventListener('click', () => window.lynx.nowaKarta('lynx://pobierania'));

function rysujPobierania(lista) {
  const cel = el('pobierania-lista');
  cel.textContent = '';
  if (!lista || !lista.length) {
    const li = document.createElement('li');
    li.className = 'drobne';
    li.textContent = 'Brak pobrań.';
    cel.appendChild(li);
    return;
  }
  for (const p of lista.slice(0, 10)) {
    const li = document.createElement('li');
    const opis = document.createElement('div');
    opis.className = 'opis';
    const nazwa = document.createElement('strong');
    nazwa.textContent = p.nazwa || p.url;
    const stan = document.createElement('span');
    stan.textContent = p.stan || '';
    opis.append(nazwa, stan);
    li.appendChild(opis);
    cel.appendChild(li);
  }
}

// Ukonczone pobrania, o ktorych juz powiedzielismy - inaczej kazde odswiezenie
// listy zglaszalo te same pliki od nowa.
const zgloszonePobrania = new Set();

window.lynx.naPobierania((lista) => {
  // Ukonczony plik zglaszamy raz, z wejsciem w plik i w katalog: bez tego
  // jedynym sladem konca pobierania bylo zgasniecie odznaki.
  for (const p of lista || []) {
    if (p.stan !== 'ukonczone' || zgloszonePobrania.has(p.id)) continue;
    // Zbior nie moze rosnac bez konca przy dlugiej sesji - trzymamy ostatnie 200.
    if (zgloszonePobrania.size >= 200) {
      zgloszonePobrania.delete(zgloszonePobrania.values().next().value);
    }
    zgloszonePobrania.add(p.id);
    zapytajWPowiadomieniu('Pobrano: ' + (p.nazwa || p.url || 'plik'), [
      { tekst: 'Otwórz', glowny: true, akcja: () => window.lynx.otworzPobranyPlik(p.id) },
      { tekst: 'Katalog', akcja: () => window.lynx.otworzFolderPobrania(p.id) },
      { tekst: 'Zamknij', odmowa: true, akcja: () => {} },
    ]);
  }
  // Stany pochodza z pobierania.js: 'w-toku' | 'wstrzymane' | 'ukonczone' |
  // 'anulowane' | 'przerwane' | 'blad'. Odznaka liczyla nieistniejace 'trwa'
  // i nigdy sie nie zapalala (audyt 16.09.2026).
  const trwajace = (lista || []).filter((p) => p.stan === 'w-toku' || p.stan === 'wstrzymane');
  const odznaka = el('odznaka-pobierania');
  odznaka.textContent = String(trwajace.length);
  odznaka.classList.toggle('ukryty', trwajace.length === 0);
  if (!el('panel-pobieran').classList.contains('ukryty')) rysujPobierania(lista);
});

// Wyszukiwarka kart
const przyciskListaKart = el('przycisk-lista-kart');
przyciskListaKart.addEventListener('click', (zd) => {
  zd.stopPropagation();
  otworzWyszukiwarkeKart();
});

function otworzWyszukiwarkeKart() {
  if (!przelaczWarstwe('panel-kart', przyciskListaKart)) return;
  const pole = el('kart-szukaj');
  pole.value = '';
  wybranaKarta = -1;
  rysujListeKart('');
  pole.focus();
}

let trafieniaKart = [];
let wybranaKarta = -1;
el('kart-szukaj').addEventListener('input', (zd) => {
  wybranaKarta = -1;
  rysujListeKart(zd.target.value);
});

function rysujListeKart(fraza) {
  const cel = el('kart-lista');
  const pole = el('kart-szukaj');
  cel.textContent = '';
  trafieniaKart = karty.filter((k) => pasuje(k.tytul + ' ' + k.url, fraza));
  if (wybranaKarta >= trafieniaKart.length) wybranaKarta = trafieniaKart.length - 1;
  if (!trafieniaKart.length) {
    const pusty = document.createElement('li');
    pusty.className = 'drobne';
    pusty.textContent = 'Brak kart pasujących do frazy.';
    cel.appendChild(pusty);
    pole.removeAttribute('aria-activedescendant');
    return;
  }
  trafieniaKart.forEach((k, i) => {
    const li = document.createElement('li');
    // Lista jest obslugiwana strzalkami, wiec musi byc polem wyboru dla
    // czytnika ekranu, a pole szukania musi wskazywac wybrana pozycje.
    li.id = 'karta-poz-' + i;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(i === wybranaKarta));
    li.classList.toggle('wybrana', i === wybranaKarta);
    const opis = document.createElement('div');
    opis.className = 'opis';
    const tytul = document.createElement('strong');
    tytul.textContent = k.tytul;
    const adres = document.createElement('span');
    adres.textContent = k.url;
    opis.append(tytul, adres);
    li.appendChild(opis);
    li.addEventListener('click', () => wybierzKarteZListy(k.id));
    cel.appendChild(li);
  });
  if (wybranaKarta >= 0) pole.setAttribute('aria-activedescendant', 'karta-poz-' + wybranaKarta);
  else pole.removeAttribute('aria-activedescendant');
}

function wybierzKarteZListy(id) {
  el('panel-kart').classList.add('ukryty');
  window.lynx.przelaczKarte(id);
}

el('kart-szukaj').addEventListener('keydown', (zd) => {
  const kroki = { ArrowDown: 1, ArrowUp: -1 };
  const krok = kroki[zd.key];
  if (krok) {
    zd.preventDefault();
    if (!trafieniaKart.length) return;
    wybranaKarta = Math.min(trafieniaKart.length - 1, Math.max(0, wybranaKarta + krok));
    rysujListeKart(el('kart-szukaj').value);
    return;
  }
  if (zd.key === 'Enter') {
    zd.preventDefault();
    const wybor = trafieniaKart[wybranaKarta] || trafieniaKart[0];
    if (wybor) wybierzKarteZListy(wybor.id);
  }
});

// PASEK ZNAJDOWANIA NA STRONIE
const znajdzPole = el('znajdz-pole');

function otworzZnajdz() {
  paskiZnajdz.classList.remove('ukryty');
  // Pasek bierze wiersz z obszaru strony - inaczej schowalby sie za nia,
  // bo widoki kart leza nad powloka.
  window.lynx.znajdzOtwarty(true);
  znajdzPole.focus();
  znajdzPole.select();
}

function zamknijZnajdz() {
  paskiZnajdz.classList.add('ukryty');
  window.lynx.znajdzOtwarty(false);
  window.lynx.znajdzKoniec();
  el('znajdz-licznik').textContent = '0/0';
}

el('przycisk-znajdz').addEventListener('click', otworzZnajdz);
el('znajdz-zamknij').addEventListener('click', zamknijZnajdz);
el('znajdz-nastepny').addEventListener('click', () => szukaj(true));
el('znajdz-poprzedni').addEventListener('click', () => szukaj(false));
el('znajdz-wielkosc').addEventListener('change', () => szukaj(true, false));

function szukaj(wPrzod, nastepny = true) {
  const fraza = znajdzPole.value;
  if (!fraza) { window.lynx.znajdzKoniec(); return; }
  window.lynx.znajdz(fraza, {
    wstecz: !wPrzod,
    nastepny,
    wielkoscLiter: el('znajdz-wielkosc').checked,
  });
}

znajdzPole.addEventListener('input', () => szukaj(true, false));
znajdzPole.addEventListener('keydown', (zd) => {
  if (zd.key === 'Escape') { zamknijZnajdz(); return; }
  if (zd.key === 'Enter') { zd.preventDefault(); szukaj(!zd.shiftKey); }
});

window.lynx.naZnaleziono((wynik) => {
  el('znajdz-licznik').textContent = (wynik.aktywny || 0) + '/' + (wynik.wszystkie || 0);
});

// PALETA POLECEN
const POLECENIA = [
  { grupa: 'karty', nazwa: 'Nowa karta', akcja: () => window.lynx.nowaKarta('lynx://start') },
  { grupa: 'karty', nazwa: 'Nowa karta prywatna', akcja: () => window.lynx.nowaKarta('lynx://start', { prywatna: true }) },
  { grupa: 'karty', nazwa: 'Przywróć zamkniętą kartę', akcja: () => window.lynx.przywrocKarte() },
  { grupa: 'karty', nazwa: 'Zamknij duplikaty kart', akcja: async () => {
    const ile = await window.lynx.zamknijDuplikaty();
    powiadom(ile ? 'Zamknięto duplikatów: ' + ile : 'Brak duplikatów do zamknięcia');
  } },
  { grupa: 'karty', nazwa: 'Przypnij bieżącą kartę', akcja: () => kartaAktywna && window.lynx.przypnijKarte(kartaAktywna.id) },
  { grupa: 'karty', nazwa: 'Wycisz bieżącą kartę', akcja: () => kartaAktywna && window.lynx.wyciszKarte(kartaAktywna.id) },
  { grupa: 'karty', nazwa: 'Widok dzielony', akcja: () => window.lynx.podzial(null) },
  { grupa: 'karty', nazwa: 'Otwórz plik z dysku', akcja: () => window.lynx.otworzPlik() },
  { grupa: 'karty', nazwa: 'Kopiuj wszystkie karty jako listę odsyłaczy', akcja: async () => {
    const tekst = spisKartMarkdown(karty);
    if (!tekst) { powiadom('Nie ma czego kopiować.', 'blad'); return; }
    await window.lynx.kopiujTekst(tekst);
    powiadom('Skopiowano odsyłaczy: ' + tekst.split('\n').length);
  } },
  { grupa: 'strona', nazwa: 'Kopiuj adres strony', akcja: async () => { await window.lynx.kopiujAdres(); powiadom('Adres skopiowany.'); } },
  { grupa: 'strona', nazwa: 'Zrzut całej strony', akcja: async () => { const w = await window.lynx.zrzuty.wykonaj({ pelna: true }); powiadom(w.ok ? 'Zapisano zrzut.' : w.blad, w.ok ? 'sukces' : 'blad'); } },
  { grupa: 'strona', nazwa: 'Zapisz stronę do PDF', akcja: async () => { const w = await window.lynx.zrzuty.pdf(); powiadom(w.ok ? 'Zapisano PDF.' : w.blad, w.ok ? 'sukces' : 'blad'); } },
  { grupa: 'strona', nazwa: 'Tryb czytnika', akcja: () => el('przycisk-czytnik').click() },
  { grupa: 'strona', nazwa: 'Znajdź na stronie', akcja: otworzZnajdz },
  { grupa: 'strona', nazwa: 'Wyczyść dane tej witryny', akcja: async () => { const w = await window.lynx.wyczyscDaneWitryny(); powiadom(w.ok ? 'Wyczyszczono dane witryny.' : w.blad, w.ok ? 'sukces' : 'blad'); } },
  { grupa: 'narzędzia', nazwa: 'Notatnik', akcja: () => window.lynx.nowaKarta('lynx://notatki') },
  { grupa: 'narzędzia', nazwa: 'Zrzuty ekranu', akcja: () => window.lynx.nowaKarta('lynx://zrzuty') },
  { grupa: 'narzędzia', nazwa: 'Dane witryn', akcja: () => window.lynx.nowaKarta('lynx://dane-witryn') },
  { grupa: 'narzędzia', nazwa: 'Menedżer zadań', akcja: () => window.lynx.nowaKarta('lynx://zadania') },
  { grupa: 'narzędzia', nazwa: 'Konta Danaco AI', akcja: () => window.lynx.nowaKarta('lynx://ai') },
  { grupa: 'karty', nazwa: 'Przywróć poprzednią sesję', akcja: async () => {
    const w = await window.lynx.przestrzenie.przywrocPoprzednia();
    powiadom(w.ok ? 'Przywrócono kart: ' + w.otwarte : 'Brak zapisanej poprzedniej sesji.');
  } },
  { grupa: 'narzędzia', nazwa: 'Przestrzenie robocze', akcja: () => window.lynx.nowaKarta('lynx://przestrzenie') },
  { grupa: 'narzędzia', nazwa: 'Historia', akcja: () => window.lynx.nowaKarta('lynx://historia') },
  { grupa: 'narzędzia', nazwa: 'Zakładki', akcja: () => window.lynx.nowaKarta('lynx://zakladki') },
  { grupa: 'narzędzia', nazwa: 'Pobierania', akcja: () => window.lynx.nowaKarta('lynx://pobierania') },
  { grupa: 'narzędzia', nazwa: 'Menedżer haseł', akcja: () => window.lynx.nowaKarta('lynx://hasla') },
  { grupa: 'narzędzia', nazwa: 'Rozszerzenia', akcja: () => window.lynx.nowaKarta('lynx://rozszerzenia') },
  { grupa: 'narzędzia', nazwa: 'Tarcza prywatności', akcja: () => window.lynx.nowaKarta('lynx://tarcza') },
  { grupa: 'narzędzia', nazwa: 'Uprawnienia stron', akcja: () => window.lynx.nowaKarta('lynx://uprawnienia') },
  { grupa: 'narzędzia', nazwa: 'Skróty klawiszowe', akcja: () => window.lynx.nowaKarta('lynx://skroty') },
  { grupa: 'ustawienia', nazwa: 'Ustawienia', akcja: () => window.lynx.nowaKarta('lynx://ustawienia') },
  { grupa: 'ustawienia', nazwa: 'Przełącz motyw', akcja: () => wykonajAkcje('motyw') },
  { grupa: 'Danaco AI', nazwa: 'Otwórz panel Danaco AI', akcja: () => window.lynx.przelaczPanel(true) },
  { grupa: 'Danaco AI', nazwa: 'Streść tę stronę', akcja: () => { window.lynx.przelaczPanel(true); panel.narzedzie('streszcz'); } },
  { grupa: 'Danaco AI', nazwa: 'Przetłumacz tę stronę', akcja: () => { window.lynx.przelaczPanel(true); panel.narzedzie('przetlumacz'); } },
  { grupa: 'Danaco AI', nazwa: 'Nowa rozmowa', akcja: () => { window.lynx.przelaczPanel(true); panel.nowaRozmowa(); } },
];

const paleta = new Paleta({
  polecenia: POLECENIA,
  doAI: (tekst) => { window.lynx.przelaczPanel(true); panel.wyslij(tekst); },
});
// Przestrzenie robocze w palecie: zmiana sprawy to najczestsza rzecz, po
// ktora sie do niej siega, a spis trzyma proces glowny - odswiezamy go po
// kazdym otwarciu palety, zeby nowa przestrzen byla od razu widoczna.
let przestrzenieSpis = [];
async function doczytajPrzestrzenie() {
  try { przestrzenieSpis = await window.lynx.przestrzenie.lista() || []; }
  catch { przestrzenieSpis = []; }
}
doczytajPrzestrzenie();

paleta.ustawDynamiczne(() => karty.map((k) => ({
  grupa: 'karta',
  nazwa: k.tytul,
  akcja: () => window.lynx.przelaczKarte(k.id),
})).concat(przestrzenieSpis.map((p) => ({
  grupa: 'przestrzeń',
  nazwa: 'Przełącz na: ' + p.nazwa,
  akcja: async () => {
    const ile = await window.lynx.przestrzenie.otworz(p.id, { przelacz: true });
    powiadom(ile ? 'Przestrzeń „' + p.nazwa + '": otwarto kart ' + ile
      : 'Przestrzeń „' + p.nazwa + '" jest pusta.', ile ? 'sukces' : 'blad');
  },
}))));

// Wysokosc paska gornego trafia do zmiennej CSS: warstwy podreczne, panel AI
// i pasek znajdowania kotwicza sie do niej zamiast do sumy stalych wysokosci.
// Bez tego przy pasku pionowym (brak wiersza kart) albo przy widocznym pasku
// zakladek wszystkie te warstwy mijaly sie z paskiem (audyt 16.09.2026).
function zmierzPasek() {
  const pasek = el('pasek-gorny');
  if (!pasek) return;
  document.documentElement.style.setProperty('--wysokosc-paska', pasek.offsetHeight + 'px');
}
zmierzPasek();
window.addEventListener('resize', zmierzPasek);
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(zmierzPasek).observe(el('pasek-gorny'));
}

// USTAWIENIA POWLOKI (motyw, gestosc, pasek zakladek)
function zastosujUstawieniaPowloki(ust) {
  const pokazZakladki = ust.paskaZakladek !== false;
  wierszZakladek.style.display = pokazZakladki ? '' : 'none';

  const motyw = ust.motyw === 'jasny' ? 'light' : ust.motyw === 'systemowy' ? null : 'dark';
  if (motyw) document.documentElement.setAttribute('data-theme', motyw);
  else document.documentElement.removeAttribute('data-theme');

  // Gestosc zwarta obniza wiersze paska - wysokosci sa te same, co w main.js.
  document.documentElement.dataset.gestosc = ust.gestoscInterfejsu === 'zwarta'
    ? 'zwarta' : 'zwykla';

  // Pasek kart pionowo: wiersz kart staje sie kolumna z lewej, a proces
  // glowny wycina obszar karty o te sama szerokosc (SZEROKOSC_KART_PIONOWO).
  document.documentElement.dataset.karty = ust.kartyPionowo === true ? 'pionowo' : 'poziomo';
  zmierzPasek();
}

// ====================== KONTO I PERSONALIZACJA ======================
// Konto niesie barwe akcentu, motyw, widocznosc przyciskow wstazki i uklad
// pulpitu. Powloka stosuje je natychmiast po przelaczeniu konta.
const PRZYCISKI_WSTAZKI = {
  czytnik: 'przycisk-czytnik', gwiazdka: 'przycisk-gwiazdka', znajdz: 'przycisk-znajdz',
  podzial: 'przycisk-podzial', zrzut: 'przycisk-zrzut', notatki: 'przycisk-notatki',
  pobierania: 'przycisk-pobierania', tarcza: 'przycisk-tarcza', ai: 'przycisk-ai',
};

function zastosujKonto(konto) {
  if (!konto) return;
  const p = konto.personalizacja || {};
  if (p.barwaAkcentu) {
    document.documentElement.style.setProperty('--dn-zloto-500', p.barwaAkcentu);
    document.documentElement.style.setProperty('--dn-akcent', p.barwaAkcentu);
  }
  // Barwy poszczegolnych elementow powloki. Proces glowny przepuszcza tylko
  // znane klucze i poprawne wartosci, wiec tu wystarczy je zalozyc albo zdjac.
  const BARWY_ELEMENTOW = {
    tlo: '--dn-tlo', powierzchnia: '--dn-powierzchnia', panel: '--dn-panel',
    tekst: '--dn-tekst', obrys: '--dn-obrys', pasek: '--dn-powierzchnia-2',
  };
  for (const [klucz, zmienna] of Object.entries(BARWY_ELEMENTOW)) {
    const wartosc = (p.barwy || {})[klucz];
    if (wartosc) document.documentElement.style.setProperty(zmienna, wartosc);
    else document.documentElement.style.removeProperty(zmienna);
  }
  if (p.motyw === 'ciemny' || p.motyw === 'jasny') {
    document.documentElement.setAttribute('data-theme', p.motyw === 'jasny' ? 'light' : 'dark');
  }
  const wstazka = p.wstazka || {};
  for (const [klucz, id] of Object.entries(PRZYCISKI_WSTAZKI)) {
    const guzik = el(id);
    // Gwiazdka i czytnik maja wlasne reguly pokazywania - tu tylko wylaczamy
    // je calkiem, gdy operator nie chce ich w pasku.
    if (guzik) guzik.classList.toggle('wylaczony-w-koncie', wstazka[klucz] === false);
  }
  const znacznik = el('przycisk-konto');
  if (znacznik) {
    znacznik.style.color = konto.barwa || '';
    znacznik.title = 'Konto: ' + konto.nazwa;
    znacznik.setAttribute('aria-label', 'Konto: ' + konto.nazwa);
  }
}

// Przyciski akcji rozszerzen na pasku narzedzi. Rozszerzenie z oknem akcji
// dostaje wlasny guzik - bez tego dalo sie je tylko wlaczyc na lynx://rozszerzenia.
async function odswiezAkcjeRozszerzen() {
  const pojemnik = el('akcje-rozszerzen');
  if (!pojemnik || !window.lynx.rozszerzenia) return;
  let lista = [];
  try { lista = await window.lynx.rozszerzenia.lista(); } catch { return; }
  pojemnik.textContent = '';
  for (const w of lista) {
    if (!w.zaladowane || !w.akcja || !w.akcja.okno) continue;
    const guzik = document.createElement('button');
    guzik.className = 'ikona';
    guzik.title = (w.akcja.tytul || w.nazwa) + ' — rozszerzenie';
    guzik.setAttribute('aria-label', w.akcja.tytul || w.nazwa);
    guzik.textContent = (w.nazwa || '?').trim().charAt(0).toUpperCase() || '⧉';
    guzik.addEventListener('click', async () => {
      const wynik = await window.lynx.rozszerzenia.otworz(w.sciezka, 'akcja');
      if (wynik && wynik.ok === false) powiadom(wynik.blad, 'blad');
    });
    pojemnik.appendChild(guzik);
  }
}
odswiezAkcjeRozszerzen();

window.lynx.konta.aktywne().then(zastosujKonto);
window.lynx.konta.naZmiane(zastosujKonto);
// Przycisk konta: menu z listą kont i przełączeniem jednym kliknięciem.
// Samo otwieranie strony kont wymagało trzech kroków do zmiany konta.
async function menuKont(zdarzenie) {
  zdarzenie.preventDefault();
  const lista = await window.lynx.konta.lista();
  const prostokat = el('przycisk-konto').getBoundingClientRect();
  const pozycje = lista.map((k) => ({
    nazwa: (k.aktywne ? '\u2713 ' : '') + k.nazwa,
    akcja: () => { if (!k.aktywne) window.lynx.konta.przelacz(k.id); },
  }));
  pozycje.push({ rozdzielnik: true });
  pozycje.push({ nazwa: 'Zarządzaj kontami…', akcja: () => window.lynx.nowaKarta('lynx://konta') });
  pokazMenuKontekstowe(pozycje, prostokat.left, prostokat.bottom);
}
el('przycisk-konto').addEventListener('click', menuKont);
el('przycisk-konto').addEventListener('contextmenu', menuKont);

window.lynx.pobierzUstawienia().then(zastosujUstawieniaPowloki);
window.lynx.naUstawienia(zastosujUstawieniaPowloki);

// PANEL DANACO AI
const panel = new PanelAI();
panel.start();
// Panel wystawiony do przegladu maszynowego - te same metody, ktorych uzywaja
// przyciski naglowka panelu. Nie daje zadnych uprawnien ponad powloke.
window.lynxPanelAI = panel;

function pokazPanel(otwarty) {
  panelAI.classList.toggle('ukryty', !otwarty);
  // Dok konsoli ustepuje panelowi: ta sama szerokosc, ktora proces glowny
  // odcina od obszaru karty.
  document.documentElement.style.setProperty('--przesuniecie-panelu',
    otwarty ? 'var(--szerokosc-panelu)' : '0px');
  el('przycisk-ai').classList.toggle('aktywny', otwarty);
  if (otwarty) el('ai-pole').focus();
}

el('przycisk-ai').addEventListener('click', () => window.lynx.przelaczPanel());
el('ai-zamknij').addEventListener('click', () => window.lynx.przelaczPanel(false));
window.lynx.naPanel((stan) => pokazPanel(stan.otwarty));
// Pelny ekran strony: powloka chowa sie, zeby obraz nie byl przyciety.
window.lynx.naPelnyEkran((stan) => {
  document.documentElement.classList.toggle('pelny-ekran', Boolean(stan.wlaczony));
  if (stan.wlaczony) powiadom('Strona przeszła w tryb pełnoekranowy — Esc wychodzi.');
});
window.lynx.stanPanelu().then((stan) => pokazPanel(stan.otwarty));

// Ustawienia polaczenia z rdzeniem AI (sekcja w panelu).
async function wczytajUstawieniaDoFormularza() {
  const u = await window.lynx.pobierzUstawienia();
  el('ust-ai-url').value = u.aiUrl || '';
  el('ust-ai-url-zapas').value = u.aiUrlZapasowy || '';
  el('ust-ai-token').value = u.aiToken || '';
  el('ust-jezyk').value = u.jezykRozpoznawania || 'pl-PL';
}

el('ust-zapisz').addEventListener('click', async () => {
  await window.lynx.zapiszUstawienia({
    aiUrl: el('ust-ai-url').value.trim(),
    aiUrlZapasowy: el('ust-ai-url-zapas').value.trim(),
    aiToken: el('ust-ai-token').value.trim(),
    jezykRozpoznawania: el('ust-jezyk').value.trim() || 'pl-PL',
  });
  powiadom('Zapisano ustawienia rdzenia. Łączenie ponowne…');
});

wczytajUstawieniaDoFormularza();

// STEROWANIE GLOSEM (Web Speech API)
const przyciskMik = el('ai-mikrofon');
const wskaznikNasluch = el('ai-nasluch');
const RozpoznawanieMowy = window.SpeechRecognition || window.webkitSpeechRecognition;
let rozpoznawanie = null;
let nasluchuje = false;

async function jezykRozpoznawania() {
  try {
    const u = await window.lynx.pobierzUstawienia();
    return u.jezykRozpoznawania || 'pl-PL';
  } catch { return 'pl-PL'; }
}

function ustawNasluch(wlacz) {
  nasluchuje = wlacz;
  wskaznikNasluch.classList.toggle('ukryty', !wlacz);
  przyciskMik.classList.toggle('aktywny', wlacz);
}

async function przelaczMikrofon() {
  if (!RozpoznawanieMowy) {
    powiadom('Rozpoznawanie mowy jest niedostępne w tym środowisku.', 'blad');
    return;
  }
  if (nasluchuje && rozpoznawanie) { rozpoznawanie.stop(); return; }

  rozpoznawanie = new RozpoznawanieMowy();
  rozpoznawanie.lang = await jezykRozpoznawania();
  rozpoznawanie.interimResults = true;
  rozpoznawanie.continuous = false;
  rozpoznawanie.maxAlternatives = 1;

  const pole = el('ai-pole');
  let finalny = '';
  rozpoznawanie.addEventListener('result', (zd) => {
    let tymczasowy = '';
    for (let i = zd.resultIndex; i < zd.results.length; i++) {
      const wynik = zd.results[i];
      if (wynik.isFinal) finalny += wynik[0].transcript;
      else tymczasowy += wynik[0].transcript;
    }
    pole.value = (finalny + tymczasowy).trimStart();
  });
  rozpoznawanie.addEventListener('error', (zd) => {
    ustawNasluch(false);
    powiadom('Rozpoznawanie mowy: ' + (zd.error === 'not-allowed'
      ? 'brak zgody na mikrofon' : String(zd.error || 'błąd')), 'blad');
  });
  rozpoznawanie.addEventListener('end', () => {
    ustawNasluch(false);
    if (pole.value.trim()) panel.wyslij();
  });

  try { rozpoznawanie.start(); ustawNasluch(true); }
  catch { ustawNasluch(false); }
}

przyciskMik.addEventListener('click', przelaczMikrofon);
if (!RozpoznawanieMowy) przyciskMik.title = 'Dyktowanie niedostępne';

// ZDARZENIA Z PROCESU GLOWNEGO
window.lynx.naPowiadomienie((p) => powiadom(p.tekst, p.rodzaj));
window.lynx.naOtworzZnajdz(otworzZnajdz);
window.lynx.naOtworzPalete(() => { doczytajPrzestrzenie(); paleta.otworz(); });
window.lynx.naOtworzKarty(otworzWyszukiwarkeKart);
window.lynx.naFokusAdres(() => { poleAdresu.focus(); poleAdresu.select(); });

// Zapytanie o uprawnienie strony: decyzja zapada tutaj, domyslnie odmowa.
window.lynx.naUprawnienie((zapytanie) => {
  zapytajWPowiadomieniu(zapytanie.origin + ' prosi o dostęp: ' + zapytanie.etykieta, [
    { tekst: 'Odmów', odmowa: true, akcja: () => window.lynx.uprawnienia.rozstrzygnij(zapytanie.klucz, false, true) },
    { tekst: 'Zezwól', glowny: true,
      akcja: () => window.lynx.uprawnienia.rozstrzygnij(zapytanie.klucz, true, true) },
  ]);
});

/**
 * Pytanie z przyciskami w warstwie powiadomien. Zwraca wezel, zeby wolajacy mogl
 * go zamknac. Uzywane przez uprawnienia stron i propozycje zapisu hasla.
 */
function zapytajWPowiadomieniu(tekst, akcje) {
  const wezel = document.createElement('div');
  wezel.className = 'powiadomienie';
  wezel.style.pointerEvents = 'auto';
  // Trwale: zostaje do rozstrzygniecia. Rola dialogu i fokus na przycisku
  // glownym - pytanie musi byc dostepne takze z klawiatury i dla czytnika.
  wezel.dataset.trwale = '1';
  wezel.setAttribute('role', 'alertdialog');
  wezel.setAttribute('aria-label', tekst);

  const tresc = document.createElement('div');
  tresc.textContent = tekst;
  wezel.appendChild(tresc);

  const rzad = document.createElement('div');
  rzad.className = 'powiadomienie-akcje';
  for (const a of akcje) {
    const przycisk = document.createElement('button');
    przycisk.className = a.glowny ? 'glowny' : 'drugorzedny';
    przycisk.textContent = a.tekst;
    // Escape ma zamknac pytanie decyzja odmowna - stad jawne oznaczenie.
    if (a.odmowa) przycisk.dataset.odmowa = '1';
    przycisk.addEventListener('click', () => { wezel.remove(); a.akcja(); });
    rzad.appendChild(przycisk);
  }
  wezel.appendChild(rzad);
  el('powiadomienia').appendChild(wezel);
  // Fokus na przycisk glowny, ale nie wyrywamy go z pola tekstowego, w ktorym
  // uzytkownik wlasnie pisze (pasek adresu, szukanie na stronie).
  const glowny = rzad.querySelector('button.glowny') || rzad.querySelector('button');
  const akt = document.activeElement;
  const pisze = akt && (akt.tagName === 'INPUT' || akt.tagName === 'TEXTAREA');
  if (glowny && !pisze) glowny.focus();
  return wezel;
}

// Powierzchnia powloki dla przegladu maszynowego: te same funkcje, ktorych
// uzywaja pytania o uprawnienia i o zapis hasla. Nie daje zadnych uprawnien
// ponad to, co ma juz kod powloki.
window.lynxPowloka = { pytanie: zapytajWPowiadomieniu, powiadom, odsylacz: odsylaczMarkdown,
  spisKart: spisKartMarkdown };

// Propozycja zapisu danych logowania. Strona wyslala je po formularzu, ale NIC
// nie jest zapisane, dopoki nie padnie zgoda tutaj - baner w samej stronie ginal
// razem z nawigacja po zalogowaniu.
window.lynx.naPropozycjeHasla(async (p) => {
  zapytajWPowiadomieniu(
    'Zapisać dane logowania dla ' + p.domena + (p.login ? ' (' + p.login + ')' : '') + '?',
    [
      { tekst: 'Nie zapisuj', odmowa: true, akcja: () => window.lynx.hasla.odrzucPropozycje() },
      { tekst: 'Zapisz', glowny: true, akcja: async () => {
        const w = await window.lynx.hasla.zapiszPropozycje();
        powiadom(w && w.ok ? 'Zapisano dane logowania dla ' + p.domena
          : (w && w.blad) || 'Nie udało się zapisać.', w && w.ok ? 'sukces' : 'blad');
      } },
    ]);
});

// Zlecenie z menu podrecznego strony: panel juz jest otwarty, tresc idzie
// prosto do biezacego toru razem z kontekstem strony.
window.lynx.naZlecenieAI((z) => {
  panel.wyslij(z.polecenie, z.tekst
    ? { url: z.url, tytul: z.tytul, tekst: z.tekst }
    : undefined);
});

// ============================ KONSOLA STRONY ============================
// Dok u dolu okna: komunikaty console.* biezacej karty, filtr i wiersz
// polecen wykonywany w kontekscie strony. Proces glowny kurczy obszar karty
// o wysokosc doku, wiec panel nie zaslania tresci.
const dokKonsoli = el('dok-konsoli');
const konsolaLista = el('konsola-lista');
const konsolaPole = el('konsola-pole');
const konsolaFiltr = el('konsola-filtr');
const konsolaPoziom = el('konsola-poziom');
let wpisyKonsoli = [];
const historiaPolecen = [];
let indeksHistorii = -1;

function czyWpisPasuje(w) {
  const poziom = konsolaPoziom.value;
  if (poziom && String(w.poziom) !== poziom
      && !(poziom === 'error' && String(w.poziom) === '3')
      && !(poziom === 'warning' && String(w.poziom) === '2')) return false;
  const fraza = konsolaFiltr.value.trim().toLowerCase();
  return !fraza || String(w.tekst).toLowerCase().includes(fraza);
}

function klasaPoziomu(poziom) {
  const p = String(poziom);
  if (p === 'error' || p === '3') return 'wpis-blad';
  if (p === 'warning' || p === '2') return 'wpis-ostrzezenie';
  if (p === 'polecenie') return 'wpis-polecenie';
  if (p === 'wynik') return 'wpis-wynik';
  return 'wpis-info';
}

function rysujKonsole() {
  konsolaLista.textContent = '';
  const widoczne = wpisyKonsoli.filter(czyWpisPasuje);
  if (!widoczne.length) {
    const pusty = document.createElement('li');
    pusty.className = 'drobne';
    pusty.textContent = wpisyKonsoli.length
      ? 'Brak komunikatów pasujących do filtra.'
      : 'Konsola tej karty jest pusta.';
    konsolaLista.append(pusty);
    return;
  }
  for (const w of widoczne) konsolaLista.append(wierszKonsoli(w));
  konsolaLista.scrollTop = konsolaLista.scrollHeight;
}

/** Pojedynczy wiersz konsoli - uzywany przy rysowaniu calosci i przy dopisaniu. */
function wierszKonsoli(w) {
  const li = document.createElement('li');
  li.className = klasaPoziomu(w.poziom);
  const tresc = document.createElement('span');
  tresc.className = 'konsola-tresc';
  tresc.textContent = w.tekst;
  li.append(tresc);
  if (w.zrodlo) {
    const zrodlo = document.createElement('span');
    zrodlo.className = 'drobne konsola-zrodlo';
    zrodlo.textContent = w.zrodlo.replace(/^.*\//, '') + (w.linia ? ':' + w.linia : '');
    li.append(zrodlo);
  }
  return li;
}

async function odswiezKonsole() {
  wpisyKonsoli = await window.lynx.konsola.lista();
  rysujKonsole();
}

async function przelaczKonsole(wymus) {
  const otwarta = await window.lynx.konsola.panel(wymus);
  dokKonsoli.classList.toggle('ukryty', !otwarta);
  if (otwarta) {
    if (zakladkaDoku === 'siec') await rysujSiec();
    else if (zakladkaDoku === 'magazyn') await rysujMagazyn();
    else { await odswiezKonsole(); konsolaPole.focus(); }
  }
  return otwarta;
}

window.lynx.konsola.naWpis((nowe) => {
  if (!Array.isArray(nowe)) return;
  if (!nowe.length) { wpisyKonsoli = []; rysujKonsole(); return; }
  // Lista rosnie o nowe wiersze zamiast byc budowana od zera - przy buforze
  // 400 wpisow kazdy komunikat kosztowal pelne przeliczenie ukladu doku.
  const bylyWidoczne = wpisyKonsoli.some(czyWpisPasuje);
  wpisyKonsoli.push(...nowe);
  if (dokKonsoli.classList.contains('ukryty')) return;
  if (!bylyWidoczne) { rysujKonsole(); return; }
  const dopisywane = nowe.filter(czyWpisPasuje);
  if (!dopisywane.length) return;
  for (const w of dopisywane) konsolaLista.append(wierszKonsoli(w));
  konsolaLista.scrollTop = konsolaLista.scrollHeight;
});
window.lynx.konsola.naPanel((stan) => {
  dokKonsoli.classList.toggle('ukryty', !stan.otwarta);
});

// ---- Zakladka "Siec": zapytania biezacej karty ----
const siecWidok = el('siec-widok');
const siecLista = el('siec-lista');
const siecPodsumowanie = el('siec-podsumowanie');
let zakladkaDoku = 'konsola';

function rozmiarCzytelnie(bajty) {
  const b = Number(bajty) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' kB';
  return (b / 1024 / 1024).toFixed(1) + ' MB';
}

/** Naglowki, ktorych nie wynosimy do schowka razem z poleceniem curl. */
const NAGLOWKI_POUFNE = ['cookie', 'authorization', 'proxy-authorization'];

/**
 * Zadanie jako polecenie curl: z metoda i naglowkami, ktore strona wyslala.
 * Ciasteczka i naglowki uwierzytelniajace zostaja - schowek widzi caly system,
 * a zgloszenie awarii nie potrzebuje sesji Operatora.
 */
function curlZZadania(z) {
  const czesci = ["curl -i -X " + (z.metoda || 'GET')];
  for (const [nazwa, wartosc] of Object.entries(z.naglowkiZadania || {})) {
    if (NAGLOWKI_POUFNE.includes(String(nazwa).toLowerCase())) continue;
    czesci.push("-H '" + nazwa + ': ' + String(wartosc).replace(/'/g, "'\\''") + "'");
  }
  czesci.push("'" + z.url + "'");
  return czesci.join(' ');
}

async function rysujSiec() {
  const [zadania, suma] = await Promise.all([
    window.lynx.siec.lista(), window.lynx.siec.podsumowanie(),
  ]);
  const podsumowanie = suma.zadan
    ? `${suma.zadan} zapytań · ${rozmiarCzytelnie(suma.rozmiar)} · ${suma.bledow} błędów`
    : 'brak zapytań dla tej karty';
  siecLista.textContent = '';
  const fraza = konsolaFiltr.value.trim().toLowerCase();
  let trafien = 0;
  for (const z of zadania.slice().reverse()) {
    if (fraza && !String(z.url).toLowerCase().includes(fraza)) continue;
    trafien += 1;
    const tr = document.createElement('tr');
    if (z.blad || z.status >= 400) tr.className = 'wpis-blad';
    const kom = (tekst, klasa) => {
      const td = document.createElement('td');
      td.textContent = tekst;
      if (klasa) td.className = klasa;
      return td;
    };
    tr.append(
      kom(z.metoda || '—'),
      kom(z.blad ? z.blad.replace('net::', '') : String(z.status || '—')),
      kom(z.rodzaj || '—'),
      kom(z.zPamieci ? 'z pamięci' : rozmiarCzytelnie(z.rozmiar)),
      kom(z.czasMs ? z.czasMs + ' ms' : '—'),
      kom(z.url, 'siec-adres'),
    );
    tr.title = z.url;
    // Klikniecie wiersza kopiuje zapytanie jako polecenie curl - gotowe do
    // wklejenia w terminalu przy zglaszaniu awarii uslugi.
    tr.addEventListener('click', async () => {
      await window.lynx.kopiujTekst(curlZZadania(z));
      powiadom('Skopiowano polecenie curl');
    });
    // Prawy przycisk: to, po co dotad trzeba bylo otwierac pelne DevTools.
    tr.addEventListener('contextmenu', (zd) => {
      zd.preventDefault();
      pokazMenuKontekstowe([
        { nazwa: 'Kopiuj adres żądania',
          akcja: async () => { await window.lynx.kopiujTekst(z.url); powiadom('Skopiowano adres'); } },
        { nazwa: 'Kopiuj jako curl',
          akcja: async () => { await window.lynx.kopiujTekst(curlZZadania(z)); powiadom('Skopiowano polecenie curl'); } },
        { rozdzielnik: true },
        { nazwa: 'Otwórz żądanie w nowej karcie',
          akcja: () => window.lynx.nowaKarta(z.url) },
        { nazwa: 'Pokaż tylko ten host', akcja: () => {
          let host = z.url;
          try { host = new URL(z.url).host; } catch { /* adres bez hosta zostaje caly */ }
          konsolaFiltr.value = host;
          rysujSiec();
        } },
      ], zd.clientX, zd.clientY);
    });
    // Podwojne klikniecie rozwija naglowki - bez tego jedyna droga do nich
    // byly pelne DevTools.
    tr.addEventListener('dblclick', () => {
      const juz = tr.nextElementSibling;
      if (juz && juz.classList.contains('siec-naglowki')) { juz.remove(); return; }
      const wiersz = document.createElement('tr');
      wiersz.className = 'siec-naglowki';
      const kom2 = document.createElement('td');
      kom2.colSpan = 6;
      const opis = (tytul, mapa) => {
        const pary = Object.entries(mapa || {});
        if (!pary.length) return '';
        return tytul + ':\n' + pary.map(([n, w]) => '  ' + n + ': ' + w).join('\n');
      };
      kom2.textContent = [opis('Wysłane', z.naglowkiZadania),
        opis('Odpowiedź', z.naglowkiOdpowiedzi)].filter(Boolean).join('\n\n')
        || 'Brak zapisanych nagłówków dla tego żądania.';
      wiersz.appendChild(kom2);
      tr.after(wiersz);
    });
    siecLista.append(tr);
  }
  // Podsumowanie po petli: przy wlaczonym filtrze musi mowic o tym, co widac.
  siecPodsumowanie.textContent = fraza ? podsumowanie + ` · po filtrze: ${trafien}` : podsumowanie;
  if (fraza && !trafien) siecLista.append(wierszBezTrafien(6));
}

// ---- Zakladka "Magazyn": ciasteczka i magazyny strony ----
const magazynWidok = el('magazyn-widok');
const magazynLista = el('magazyn-lista');

/** Spis magazynu strony jako plaska lista wierszy tabeli. */
async function wierszeMagazynu(gotowySpis) {
  const spis = gotowySpis || await window.lynx.magazynStrony.spis();
  return [
    ...spis.ciastka.map((c) => ({ rodzaj: 'ciastko', nazwa: c.nazwa, wartosc: c.wartosc,
      opis: c.domena + c.sciezka + (c.tylkoHttp ? ' · httpOnly' : '') })),
    ...spis.lokalny.map((w) => ({ rodzaj: 'lokalny', nazwa: w.nazwa, wartosc: w.wartosc, opis: 'localStorage' })),
    ...spis.sesyjny.map((w) => ({ rodzaj: 'sesyjny', nazwa: w.nazwa, wartosc: w.wartosc, opis: 'sessionStorage' })),
  ];
}

async function rysujMagazyn() {
  const spis = await window.lynx.magazynStrony.spis();
  const wiersze = await wierszeMagazynu(spis);
  // Obciecie listy musi byc widoczne - inaczej 200 kluczy udaje caly magazyn.
  const obciete = [];
  if ((spis.lokalnyOgolem || 0) > spis.lokalny.length) {
    obciete.push(`localStorage ${spis.lokalny.length}/${spis.lokalnyOgolem}`);
  }
  if ((spis.sesyjnyOgolem || 0) > spis.sesyjny.length) {
    obciete.push(`sessionStorage ${spis.sesyjny.length}/${spis.sesyjnyOgolem}`);
  }
  const podsumowanie = wiersze.length
    ? `${spis.ciastka.length} ciasteczek · ${spis.lokalny.length} kluczy localStorage · `
      + `${spis.sesyjny.length} sessionStorage`
      + (obciete.length ? ` · pokazano część: ${obciete.join(', ')}` : '')
    : 'ta strona nic nie trzyma w przeglądarce';
  magazynLista.textContent = '';
  const fraza = konsolaFiltr.value.trim().toLowerCase();
  let trafien = 0;
  for (const w of wiersze) {
    if (fraza && !(w.nazwa + ' ' + w.wartosc).toLowerCase().includes(fraza)) continue;
    trafien += 1;
    const tr = document.createElement('tr');
    const kom = (tekst, klasa) => {
      const td = document.createElement('td');
      td.textContent = tekst;
      if (klasa) td.className = klasa;
      return td;
    };
    tr.append(kom(w.opis), kom(w.nazwa), kom(w.wartosc, 'magazyn-wartosc'));
    const akcje = document.createElement('td');
    const usun = document.createElement('button');
    usun.className = 'drugorzedny';
    usun.textContent = 'Usuń';
    usun.addEventListener('click', async () => {
      await window.lynx.magazynStrony.usun(w.rodzaj, w.nazwa);
      await rysujMagazyn();
    });
    akcje.append(usun);
    tr.append(akcje);
    magazynLista.append(tr);
  }
  // Podsumowanie po petli: przy wlaczonym filtrze musi mowic o tym, co widac.
  el('magazyn-podsumowanie').textContent = fraza
    ? podsumowanie + ` · po filtrze: ${trafien}` : podsumowanie;
  if (fraza && !trafien) magazynLista.append(wierszBezTrafien(4));
}

/** Wiersz zastepczy w tabeli doku, gdy filtr nic nie znalazl. */
function wierszBezTrafien(kolumn) {
  const tr = document.createElement('tr');
  const td = document.createElement('td');
  td.colSpan = kolumn;
  td.className = 'drobne';
  td.textContent = 'brak trafień dla filtra';
  tr.append(td);
  return tr;
}

function pokazZakladkeDoku(nazwa) {
  zakladkaDoku = nazwa;
  const konsola = nazwa === 'konsola';
  konsolaLista.classList.toggle('ukryty', !konsola);
  el('konsola-wiersz').classList.toggle('ukryty', !konsola);
  el('konsola-poziom').parentElement.classList.toggle('ukryty', !konsola);
  siecWidok.classList.toggle('ukryty', nazwa !== 'siec');
  magazynWidok.classList.toggle('ukryty', nazwa !== 'magazyn');
  for (const [id, klucz] of [['zakladka-konsola', 'konsola'], ['zakladka-siec', 'siec'],
    ['zakladka-magazyn', 'magazyn']]) {
    el(id).classList.toggle('wybrana', nazwa === klucz);
    el(id).setAttribute('aria-selected', String(nazwa === klucz));
  }
  if (nazwa === 'siec') rysujSiec();
  else if (nazwa === 'magazyn') rysujMagazyn();
  else rysujKonsole();
}

el('zakladka-konsola').addEventListener('click', () => pokazZakladkeDoku('konsola'));
el('zakladka-siec').addEventListener('click', () => pokazZakladkeDoku('siec'));
el('zakladka-magazyn').addEventListener('click', () => pokazZakladkeDoku('magazyn'));

// Emulacja lacza: sprawdzenie, jak strona zachowa sie bez sieci albo na 3G.
el('siec-emulacja').addEventListener('change', async (zd) => {
  const w = await window.lynx.siec.emulacja(zd.target.value);
  if (!w || !w.ok) {
    zd.target.value = 'zwykla';
    powiadom((w && w.blad) || 'Nie udało się zmienić łącza.', 'blad');
    return;
  }
  powiadom(w.tryb === 'offline' ? 'Karta pracuje bez łącza'
    : w.tryb === 'wolna' ? 'Karta na wolnym łączu (3G)' : 'Łącze bez ograniczeń');
});

konsolaFiltr.addEventListener('input', () => {
  if (zakladkaDoku === 'siec') rysujSiec();
  else if (zakladkaDoku === 'magazyn') rysujMagazyn();
});
konsolaFiltr.addEventListener('input', rysujKonsole);
konsolaPoziom.addEventListener('change', rysujKonsole);
el('konsola-wyczysc').addEventListener('click', async () => {
  if (zakladkaDoku === 'siec') { await window.lynx.siec.wyczysc(); await rysujSiec(); return; }
  if (zakladkaDoku === 'magazyn') {
    const wynik = await window.lynx.wyczyscDaneWitryny();
    powiadom(wynik.ok ? 'Wyczyszczono dane: ' + wynik.origin : wynik.blad, wynik.ok ? 'sukces' : 'blad');
    await rysujMagazyn();
    return;
  }
  await window.lynx.konsola.wyczysc();
  wpisyKonsoli = [];
  rysujKonsole();
});
// Zawartosc doku do schowka: konsola jako tekst, siec jako wiersze TSV.
el('konsola-kopiuj').addEventListener('click', async () => {
  let tekst;
  if (zakladkaDoku === 'siec') {
    const zadania = await window.lynx.siec.lista();
    tekst = zadania.map((z) => [z.metoda, z.blad || z.status, z.rodzaj,
      z.rozmiar, z.czasMs + ' ms', z.url].join('\t')).join('\n');
  } else if (zakladkaDoku === 'magazyn') {
    tekst = (await wierszeMagazynu()).map((w) => [w.rodzaj, w.nazwa, w.wartosc].join('\t')).join('\n');
  } else {
    tekst = wpisyKonsoli.filter(czyWpisPasuje)
      .map((w) => '[' + w.poziom + '] ' + w.tekst + (w.zrodlo ? ' (' + w.zrodlo + ':' + w.linia + ')' : ''))
      .join('\n');
  }
  if (!tekst) { powiadom('Nie ma czego kopiować.', 'blad'); return; }
  await window.lynx.kopiujTekst(tekst);
  powiadom('Skopiowano do schowka');
});

// Integracja z panelem Danaco AI: bledy konsoli albo nieudane zapytania sieci
// ida do modelu razem z adresem strony - operator nie musi ich przepisywac.
el('konsola-ai').addEventListener('click', async () => {
  const adres = kartaAktywna ? kartaAktywna.url : '';
  let material;
  let polecenie;
  if (zakladkaDoku === 'siec') {
    const zadania = await window.lynx.siec.lista();
    const zle = zadania.filter((z) => z.blad || z.status >= 400).slice(-20);
    if (!zle.length) { powiadom('Brak nieudanych zapytań do analizy.', 'blad'); return; }
    material = zle.map((z) => (z.blad || z.status) + ' ' + z.metoda + ' ' + z.url).join('\n');
    polecenie = 'Przeanalizuj nieudane zapytania sieciowe tej strony i podpowiedz przyczynę.';
  } else if (zakladkaDoku === 'magazyn') {
    const wiersze = await wierszeMagazynu();
    if (!wiersze.length) { powiadom('Ta strona nic nie trzyma w przeglądarce.', 'blad'); return; }
    material = wiersze.slice(0, 40).map((w) => w.rodzaj + ' ' + w.nazwa + ' = ' + w.wartosc).join('\n');
    polecenie = 'Przeanalizuj dane, które ta strona trzyma w przeglądarce, i oceń ich wrażliwość.';
  } else {
    const bledy = wpisyKonsoli.filter((w) => klasaPoziomu(w.poziom) === 'wpis-blad').slice(-20);
    if (!bledy.length) { powiadom('Brak błędów konsoli do analizy.', 'blad'); return; }
    material = bledy.map((w) => w.tekst + (w.zrodlo ? ' (' + w.zrodlo + ':' + w.linia + ')' : '')).join('\n');
    polecenie = 'Przeanalizuj błędy konsoli tej strony i podpowiedz przyczynę oraz naprawę.';
  }
  await window.lynx.przelaczPanel(true);
  panel.wyslij(polecenie, { url: adres, tytul: kartaAktywna ? kartaAktywna.tytul : '', tekst: material });
});

el('konsola-zamknij').addEventListener('click', () => przelaczKonsole(false));
el('konsola-narzedzia').addEventListener('click', () => window.lynx.narzedzia.przelacz('prawo'));

el('konsola-wiersz').addEventListener('submit', async (zd) => {
  zd.preventDefault();
  const kod = konsolaPole.value.trim();
  if (!kod) return;
  historiaPolecen.push(kod);
  indeksHistorii = historiaPolecen.length;
  konsolaPole.value = '';
  await window.lynx.konsola.wykonaj(kod);
  await odswiezKonsole();
});

// Strzalki w wierszu polecen chodza po historii wpisanych wyrazen.
konsolaPole.addEventListener('keydown', (zd) => {
  if (zd.key !== 'ArrowUp' && zd.key !== 'ArrowDown') return;
  if (!historiaPolecen.length) return;
  zd.preventDefault();
  indeksHistorii += zd.key === 'ArrowUp' ? -1 : 1;
  indeksHistorii = Math.max(0, Math.min(historiaPolecen.length, indeksHistorii));
  konsolaPole.value = historiaPolecen[indeksHistorii] || '';
});

// Konsola pokazuje komunikaty AKTYWNEJ karty - przelaczenie karty odswieza bufor.
window.lynx.naKarty(() => {
  if (dokKonsoli.classList.contains('ukryty')) return;
  if (zakladkaDoku === 'siec') rysujSiec();
  else if (zakladkaDoku === 'magazyn') rysujMagazyn();
  else odswiezKonsole();
});

// Skroty obslugiwane w powloce (menu aplikacji nie widzi Escape w rendererze).
document.addEventListener('keydown', (zd) => {
  // Narzedzia deweloperskie i konsola - skroty jak w innych przegladarkach.
  if (zd.key === 'F12' || (zd.ctrlKey && zd.shiftKey && zd.key.toLowerCase() === 'i')) {
    zd.preventDefault();
    window.lynx.narzedzia.przelacz('prawo');
    return;
  }
  if (zd.ctrlKey && zd.shiftKey && zd.key.toLowerCase() === 'j') {
    zd.preventDefault();
    przelaczKonsole();
    return;
  }
  if (zd.ctrlKey && zd.altKey && zd.key.toLowerCase() === 'd') {
    zd.preventDefault();
    window.lynx.podzialUklad();
    return;
  }
  if (zd.key === 'Escape') {
    // Menu kartowe jest tworzone dynamicznie, wiec nie ma go w tablicy warstw.
    const menuKart = document.getElementById('menu-kontekstowe');
    if (menuKart) { menuKart.remove(); return; }
    // Pytanie o uprawnienie albo o zapis hasla zostaje na ekranie do decyzji -
    // Escape jest ta decyzja odmowna, inaczej dalo sie je zamknac tylko myszka.
    const pytanie = document.querySelector('#powiadomienia [data-trwale]');
    if (pytanie) {
      const odmowa = pytanie.querySelector('button[data-odmowa]');
      if (odmowa) odmowa.click(); else pytanie.remove();
      return;
    }
    if (!dokKonsoli.classList.contains('ukryty')
        && document.activeElement && dokKonsoli.contains(document.activeElement)) {
      przelaczKonsole(false);
      return;
    }
    if (paleta.czyOtwarta()) { paleta.zamknij(); return; }
    if (!paskiZnajdz.classList.contains('ukryty')) { zamknijZnajdz(); return; }
    for (const w of warstwy) el(w).classList.add('ukryty');
  }
});
