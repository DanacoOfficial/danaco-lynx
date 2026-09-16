// =============================================================================
// Danaco Lynx - logika powloki UI (renderer)
// Pasek kart, omnibox, przyciski nawigacji, panel E-Administratora.
// Komunikacja z procesem glownym wylacznie przez window.lynx (preload.js).
// =============================================================================

import { LacznikRdzen } from './eadmin/lacznik.js';

const el = (id) => document.getElementById(id);

// --- Referencje DOM -----------------------------------------------------------
const listaKart = el('lista-kart');
const poleAdresu = el('pole-adresu');
const klodka = el('klodka');
const gwiazdka = el('przycisk-gwiazdka');
const wierszZakladek = el('wiersz-zakladek');
const menuPodreczne = el('menu-podreczne');
const przyciskWstecz = el('przycisk-wstecz');
const przyciskDalej = el('przycisk-dalej');
const panelEadmin = el('panel-eadmin');
const historiaEadmin = el('eadmin-historia');
const poleEadmin = el('eadmin-pole');
const stanEadmin = el('eadmin-stan');

let adresMaFokus = false;

// =============================================================================
// KARTY I NAWIGACJA
// =============================================================================
function renderujKarty(lista) {
  listaKart.textContent = '';
  for (const karta of lista) {
    const wezel = document.createElement('div');
    wezel.className = 'karta' + (karta.aktywna ? ' aktywna' : '');
    wezel.setAttribute('role', 'tab');
    wezel.title = karta.url || karta.tytul;

    if (karta.laduje) {
      const wskaznik = document.createElement('span');
      wskaznik.className = 'wskaznik-ladowania';
      wskaznik.textContent = '⟳';
      wezel.appendChild(wskaznik);
    }

    const tytul = document.createElement('span');
    tytul.className = 'tytul';
    tytul.textContent = karta.tytul;
    wezel.appendChild(tytul);

    const zamknij = document.createElement('button');
    zamknij.className = 'zamknij';
    zamknij.textContent = '✕';
    zamknij.title = 'Zamknij karte';
    zamknij.addEventListener('click', (zd) => {
      zd.stopPropagation();
      window.lynx.zamknijKarte(karta.id);
    });
    wezel.appendChild(zamknij);

    wezel.addEventListener('click', () => window.lynx.przelaczKarte(karta.id));
    listaKart.appendChild(wezel);

    if (karta.aktywna) aktualizujPasekAdresu(karta);
  }
}

function aktualizujPasekAdresu(karta) {
  if (!adresMaFokus) {
    // Wewnetrzna strona startowa pokazujemy jako pusty omnibox.
    poleAdresu.value = karta.url === 'lynx://start/' || karta.url === 'lynx://start' ? '' : karta.url;
  }
  przyciskWstecz.disabled = !karta.mozeWstecz;
  przyciskDalej.disabled = !karta.mozeDalej;

  const opisy = {
    bezpieczna: 'Polaczenie szyfrowane (HTTPS), certyfikat prawidlowy',
    ostrzezenie: 'HTTPS z recznym wyjatkiem certyfikatu - zachowaj ostroznosc',
    niebezpieczna: 'Polaczenie nieszyfrowane lub nieznane',
    lokalna: 'Strona wewnetrzna Danaco Lynx',
    nieznana: 'Stan polaczenia nieznany',
  };
  klodka.className = 'klodka-' + (karta.bezpieczenstwo || 'nieznana');
  klodka.title = opisy[karta.bezpieczenstwo] || opisy.nieznana;

  // Gwiazdka zakladki: pelna (zlota) gdy biezacy adres jest w zakladkach.
  const jestZakladka = Boolean(karta.zakladka);
  gwiazdka.textContent = jestZakladka ? '★' : '☆';
  gwiazdka.classList.toggle('aktywna', jestZakladka);
  gwiazdka.title = jestZakladka ? 'Usun z zakladek (Ctrl+D)' : 'Dodaj do zakladek (Ctrl+D)';
}

window.lynx.naKarty(renderujKarty);

// =============================================================================
// ZAKLADKI: gwiazdka w pasku adresu + pasek zakladek
// =============================================================================
gwiazdka.addEventListener('click', () => window.lynx.przelaczZakladke());

function renderujPasekZakladek(lista) {
  wierszZakladek.textContent = '';
  if (!lista || lista.length === 0) {
    const pusto = document.createElement('span');
    pusto.className = 'zakladki-pusto';
    pusto.textContent = 'Brak zakladek — dodaj biezaca strone gwiazdka w pasku adresu.';
    wierszZakladek.appendChild(pusto);
    return;
  }
  for (const z of lista) {
    const przycisk = document.createElement('button');
    przycisk.className = 'zakladka-pasek';
    przycisk.textContent = skrocTytul(z.tytul || z.url);
    przycisk.title = z.url;
    przycisk.addEventListener('click', () => window.lynx.nawiguj(z.url));
    // Prawy przycisk myszy usuwa zakladke.
    przycisk.addEventListener('contextmenu', (zd) => {
      zd.preventDefault();
      window.lynx.usunZakladke(z.id);
    });
    wierszZakladek.appendChild(przycisk);
  }
}

function skrocTytul(tekst) {
  tekst = String(tekst || '');
  return tekst.length > 28 ? tekst.slice(0, 27) + '…' : tekst;
}

window.lynx.naZakladki(renderujPasekZakladek);
window.lynx.listaZakladek().then(renderujPasekZakladek);

// =============================================================================
// MENU PODRECZNE (historia / zakladki / pobierania / ustawienia / certyfikaty)
// =============================================================================
el('przycisk-menu').addEventListener('click', (zd) => {
  zd.stopPropagation();
  menuPodreczne.classList.toggle('ukryty');
});
document.addEventListener('click', () => menuPodreczne.classList.add('ukryty'));
menuPodreczne.querySelectorAll('button[data-strona]').forEach((b) => {
  b.addEventListener('click', () => {
    menuPodreczne.classList.add('ukryty');
    window.lynx.nowaKarta(b.dataset.strona);
  });
});

// =============================================================================
// USTAWIENIA POWLOKI (wysokosc paska zakladek, motyw) — sterowane z lynx://ustawienia
// =============================================================================
function zastosujUstawieniaPowloki(ust) {
  const pokazZakladki = ust.paskaZakladek !== false;
  wierszZakladek.style.display = pokazZakladki ? '' : 'none';
  // Wysokosc paska gornego musi zgadzac sie z ukladem widokow kart (main.js).
  document.documentElement.style.setProperty('--wysokosc-paska', pokazZakladki ? '120px' : '88px');
}

window.lynx.pobierzUstawienia().then(zastosujUstawieniaPowloki);
if (window.lynx.naUstawienia) window.lynx.naUstawienia(zastosujUstawieniaPowloki);

el('przycisk-nowa-karta').addEventListener('click', () => window.lynx.nowaKarta('lynx://start'));
przyciskWstecz.addEventListener('click', () => window.lynx.wstecz());
przyciskDalej.addEventListener('click', () => window.lynx.dalej());
el('przycisk-odswiez').addEventListener('click', () => window.lynx.odswiez());

poleAdresu.addEventListener('focus', () => { adresMaFokus = true; poleAdresu.select(); });
poleAdresu.addEventListener('blur', () => { adresMaFokus = false; });
poleAdresu.addEventListener('keydown', (zd) => {
  if (zd.key === 'Enter' && poleAdresu.value.trim()) {
    window.lynx.nawiguj(poleAdresu.value);
    poleAdresu.blur();
  }
});

// =============================================================================
// PANEL E-ADMINISTRATORA - klient rdzenia danaco-eadmin-core (strumien WS)
// =============================================================================
const paselBiegu = el('eadmin-bieg');
const opisBiegu = el('eadmin-bieg-opis');
const przyciskStop = el('eadmin-stop');

const lacznik = new LacznikRdzen(); // most: window.lynx.eadmin (patrz preload.js)

/** Aktywne bable odpowiedzi asystenta, kluczowane po id_biegu (strumien delt). */
const bableBiegow = new Map();

function dodajWiadomosc(tresc, klasa) {
  const wezel = document.createElement('div');
  wezel.className = 'wiadomosc ' + klasa;

  const tekst = document.createElement('span');
  tekst.className = 'tresc';
  tekst.textContent = tresc;
  wezel.appendChild(tekst);

  const czas = document.createElement('span');
  czas.className = 'czas';
  czas.textContent = new Date().toLocaleTimeString('pl-PL');
  wezel.appendChild(czas);

  historiaEadmin.appendChild(wezel);
  historiaEadmin.scrollTop = historiaEadmin.scrollHeight;
  return wezel;
}

/** Zwraca (tworzac w razie potrzeby) bable asystenta dla danego biegu. */
function bableDlaBiegu(idBiegu) {
  let wpis = bableBiegow.get(idBiegu);
  if (!wpis) {
    const wezel = dodajWiadomosc('', 'od-rdzenia');
    wpis = { wezel, tresc: wezel.querySelector('.tresc') };
    bableBiegow.set(idBiegu, wpis);
  }
  return wpis;
}

function ustawBieg(aktywny, opis) {
  paselBiegu.classList.toggle('ukryty', !aktywny);
  if (opis) opisBiegu.textContent = opis;
}

async function wyslijWiadomoscEadmin() {
  const tresc = poleEadmin.value.trim();
  if (!tresc) return;
  poleEadmin.value = '';
  const wezel = dodajWiadomosc(tresc, 'od-uzytkownika');
  const wynik = await lacznik.wyslij(tresc);
  if (wynik === 'w-kolejce') {
    wezel.classList.add('w-kolejce');
    wezel.title = 'W kolejce - zostanie wyslane po polaczeniu z rdzeniem';
  }
}

el('eadmin-wyslij').addEventListener('click', wyslijWiadomoscEadmin);
poleEadmin.addEventListener('keydown', (zd) => {
  if (zd.key === 'Enter' && !zd.shiftKey) {
    zd.preventDefault();
    wyslijWiadomoscEadmin();
  }
});
przyciskStop.addEventListener('click', () => lacznik.stop());

// --- Reakcja na stan polaczenia z rdzeniem --------------------------------------
lacznik.addEventListener('stan', (zd) => {
  const stan = zd.detail.stan;
  const etykiety = {
    online: 'online', offline: 'offline',
    laczenie: 'laczenie...', rozlaczony: 'rozlaczony',
  };
  stanEadmin.textContent = etykiety[stan] || stan;
  stanEadmin.className = 'stan-' + stan;
  if (stan === 'offline') {
    dodajWiadomosc('Brak polaczenia z rdzeniem - polecenia trafiaja do kolejki.', 'systemowa');
    ustawBieg(false);
  } else if (stan === 'online') {
    dodajWiadomosc('Polaczono z rdzeniem e-Administratora.', 'systemowa');
  }
});

// --- Strumien biegu -------------------------------------------------------------
lacznik.addEventListener('powitanie', (zd) => {
  const d = zd.detail || {};
  dodajWiadomosc('Rdzen ' + (d.wersja || '') + ' / silnik: ' + (d.silnik || '?') +
    (d.sesja ? ' / sesja: ' + d.sesja : ''), 'systemowa');
});
lacznik.addEventListener('start', (zd) => {
  ustawBieg(true, 'Bieg w toku' + (zd.detail.klient ? ' (' + zd.detail.klient + ')' : '') + '...');
  bableDlaBiegu(zd.detail.id_biegu); // przygotuj bable na delty
});
lacznik.addEventListener('delta', (zd) => {
  const wpis = bableDlaBiegu(zd.detail.id_biegu);
  wpis.tresc.textContent += zd.detail.tekst || '';
  historiaEadmin.scrollTop = historiaEadmin.scrollHeight;
});
lacznik.addEventListener('myslenie', (zd) => {
  if (zd.detail.tekst) dodajWiadomosc('Myslenie: ' + zd.detail.tekst, 'systemowa');
});
lacznik.addEventListener('narzedzie', (zd) => {
  dodajWiadomosc('Narzedzie: ' + (zd.detail.nazwa || '?'), 'systemowa');
});
lacznik.addEventListener('wynik', (zd) => {
  const d = zd.detail || {};
  const wpis = bableBiegow.get(d.id_biegu);
  // Jesli nie splynela zadna delta, pokaz pelny tekst wyniku.
  if (wpis && !wpis.tresc.textContent && d.tekst) wpis.tresc.textContent = d.tekst;
  bableBiegow.delete(d.id_biegu);
  ustawBieg(false);
  if (typeof d.czas_s === 'number') {
    dodajWiadomosc('Bieg zakonczony w ' + d.czas_s.toFixed(1) + ' s' +
      (typeof d.tury === 'number' ? ', tury: ' + d.tury : ''), 'systemowa');
  }
});
lacznik.addEventListener('blad', (zd) => {
  const d = zd.detail || {};
  bableBiegow.delete(d.id_biegu);
  ustawBieg(false);
  dodajWiadomosc('Blad rdzenia [' + (d.kod || '?') + ']: ' + (d.komunikat || ''), 'blad');
});
lacznik.addEventListener('wyslano-z-kolejki', (zd) => {
  dodajWiadomosc('Wyslano z kolejki: "' + zd.detail.tekst + '"', 'systemowa');
});

lacznik.start();
dodajWiadomosc('Panel E-Administratora gotowy. Skrot: Ctrl+E.', 'systemowa');

// =============================================================================
// STEROWANIE GLOSEM (Web Speech API - webkitSpeechRecognition)
// =============================================================================
const przyciskMik = el('eadmin-mikrofon');
const wskaznikNasluch = el('eadmin-nasluch');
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
    dodajWiadomosc('Rozpoznawanie mowy jest niedostepne w tym srodowisku ' +
      '(Web Speech API/webkitSpeechRecognition nie jest wspierane). ' +
      'Wpisz polecenie recznie.', 'systemowa');
    return;
  }
  if (nasluchuje && rozpoznawanie) { rozpoznawanie.stop(); return; }

  rozpoznawanie = new RozpoznawanieMowy();
  rozpoznawanie.lang = await jezykRozpoznawania();
  rozpoznawanie.interimResults = true;
  rozpoznawanie.continuous = false;
  rozpoznawanie.maxAlternatives = 1;

  let finalny = '';
  rozpoznawanie.addEventListener('result', (zd) => {
    let tymczasowy = '';
    for (let i = zd.resultIndex; i < zd.results.length; i++) {
      const wynik = zd.results[i];
      if (wynik.isFinal) finalny += wynik[0].transcript;
      else tymczasowy += wynik[0].transcript;
    }
    // Podglad na zywo w kompozytorze (transkrypcja -> pole).
    poleEadmin.value = (finalny + tymczasowy).trimStart();
  });
  rozpoznawanie.addEventListener('error', (zd) => {
    ustawNasluch(false);
    const opis = zd.error === 'not-allowed' || zd.error === 'service-not-allowed'
      ? 'brak zgody na mikrofon lub usluga mowy niedostepna'
      : String(zd.error || 'blad rozpoznawania');
    dodajWiadomosc('Rozpoznawanie mowy: ' + opis + '.', 'systemowa');
  });
  rozpoznawanie.addEventListener('end', () => {
    ustawNasluch(false);
    // Po zakonczeniu dyktowania wysylamy rozpoznana tresc do rdzenia.
    if (poleEadmin.value.trim()) wyslijWiadomoscEadmin();
  });

  try {
    rozpoznawanie.start();
    ustawNasluch(true);
  } catch {
    ustawNasluch(false);
  }
}

przyciskMik.addEventListener('click', przelaczMikrofon);
if (!RozpoznawanieMowy) przyciskMik.title = 'Rozpoznawanie mowy niedostepne w tym srodowisku';

// --- Przelaczanie panelu (przycisk + stan z procesu glownego) --------------------
function pokazPanel(otwarty) {
  panelEadmin.classList.toggle('ukryty', !otwarty);
  if (otwarty) poleEadmin.focus();
}

el('przycisk-eadmin').addEventListener('click', () => window.lynx.przelaczPanel());
el('eadmin-zamknij').addEventListener('click', () => window.lynx.przelaczPanel());
window.lynx.naPanel((stan) => pokazPanel(stan.otwarty));
window.lynx.stanPanelu().then((stan) => pokazPanel(stan.otwarty));

// =============================================================================
// USTAWIENIA RDZENIA (w panelu; pelne UI takze w lynx://ustawienia)
// =============================================================================
async function wczytajUstawieniaDoFormularza() {
  const u = await window.lynx.pobierzUstawienia();
  el('ust-rdzen-url').value = u.rdzenUrl || '';
  el('ust-rdzen-url-zapas').value = u.rdzenUrlZapasowy || '';
  el('ust-rdzen-token').value = u.rdzenToken || '';
  el('ust-jezyk').value = u.jezykRozpoznawania || 'pl-PL';
}

el('ust-zapisz').addEventListener('click', async () => {
  await window.lynx.zapiszUstawienia({
    rdzenUrl: el('ust-rdzen-url').value.trim(),
    rdzenUrlZapasowy: el('ust-rdzen-url-zapas').value.trim(),
    rdzenToken: el('ust-rdzen-token').value.trim(),
    jezykRozpoznawania: el('ust-jezyk').value.trim() || 'pl-PL',
  });
  // Zapis w main.js wywola ponowne polaczenie WebSocket rdzenia.
  dodajWiadomosc('Zapisano ustawienia rdzenia. Laczenie ponowne...', 'systemowa');
});

wczytajUstawieniaDoFormularza();
