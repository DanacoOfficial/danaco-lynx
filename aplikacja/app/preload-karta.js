// =============================================================================
// Danaco Lynx - preload widokow kart (tresc stron WWW)
//
// BEZPIECZENSTWO: strony z internetu NIE dostaja zadnego API.
// Minimalny most jest udostepniany WYLACZNIE stronom wewnetrznym lynx://
// (potrzebny stronie ostrzezenia certyfikatu do dodania wyjatku).
// =============================================================================
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

if (window.location.protocol === 'lynx:') {
  // BEZPIECZENSTWO: to API dostaja WYLACZNIE zaufane strony wewnetrzne lynx://
  // (biala lista w protokol.js). Strony z internetu nie przechodza tego warunku.
  contextBridge.exposeInMainWorld('lynxWewnetrzne', {
    /**
     * Dodaje wyjatek certyfikatu dla hosta i ponawia nawigacje do url.
     * Wywolywane ze strony lynx://ostrzezenie-cert.
     */
    dodajWyjatekCert: (host, url) => ipcRenderer.invoke('cert:dodaj-wyjatek', host, url),

    // --- Nawigacja (strona startowa, kafle, klikniecia w liscie) ---------------
    nawiguj: (tekst) => ipcRenderer.invoke('karta:nawiguj', tekst),
    nowaKarta: (url) => ipcRenderer.invoke('karta:nowa', url),

    // --- Historia ---------------------------------------------------------------
    historiaLista: (opcje) => ipcRenderer.invoke('historia:lista', opcje),
    historiaUsun: (id) => ipcRenderer.invoke('historia:usun', id),
    historiaWyczysc: () => ipcRenderer.invoke('historia:wyczysc'),

    // --- Zakladki ----------------------------------------------------------------
    zakladkiLista: () => ipcRenderer.invoke('zakladki:lista'),
    zakladkiDodaj: (url, tytul) => ipcRenderer.invoke('zakladki:dodaj', url, tytul),
    zakladkiUsun: (id) => ipcRenderer.invoke('zakladki:usun', id),

    // --- Pobierania --------------------------------------------------------------
    pobieraniaLista: () => ipcRenderer.invoke('pobierania:lista'),
    pobieraniaPauza: (id) => ipcRenderer.invoke('pobierania:pauza', id),
    pobieraniaWznow: (id) => ipcRenderer.invoke('pobierania:wznow', id),
    pobieraniaAnuluj: (id) => ipcRenderer.invoke('pobierania:anuluj', id),
    pobieraniaOtworzFolder: (id) => ipcRenderer.invoke('pobierania:otworz-folder', id),
    pobieraniaUsun: (id) => ipcRenderer.invoke('pobierania:usun', id),
    pobieraniaWyczysc: () => ipcRenderer.invoke('pobierania:wyczysc'),

    // --- Certyfikaty (menedzer wyjatkow) -----------------------------------------
    certLista: () => ipcRenderer.invoke('cert:lista-wyjatkow'),
    certUsun: (host) => ipcRenderer.invoke('cert:usun-wyjatek', host),

    // --- Ustawienia --------------------------------------------------------------
    ustawieniaPobierz: () => ipcRenderer.invoke('ustawienia:pobierz'),
    ustawieniaZapisz: (czesc) => ipcRenderer.invoke('ustawienia:zapisz', czesc),

    // --- Rozszerzenia Chrome (menedzer lynx://rozszerzenia) ----------------------
    rozszLista: () => ipcRenderer.invoke('rozsz:lista'),
    rozszStanWarstwy: () => ipcRenderer.invoke('rozsz:stan-warstwy'),
    rozszWlacz: (sciezka) => ipcRenderer.invoke('rozsz:wlacz', sciezka),
    rozszWylacz: (sciezka) => ipcRenderer.invoke('rozsz:wylacz', sciezka),
    rozszUsun: (sciezka) => ipcRenderer.invoke('rozsz:usun', sciezka),
    rozszZaladujRozpakowane: () => ipcRenderer.invoke('rozsz:zaladuj-rozpakowane'),

    // --- Menedzer hasel (lynx://hasla) -------------------------------------------
    haslaStan: () => ipcRenderer.invoke('hasla:stan'),
    haslaLista: () => ipcRenderer.invoke('hasla:lista'),
    haslaPobierz: (id) => ipcRenderer.invoke('hasla:pobierz', id),
    haslaGeneruj: (dlugosc, opcje) => ipcRenderer.invoke('hasla:generuj', dlugosc, opcje),
    haslaZapisz: (wpis) => ipcRenderer.invoke('hasla:zapisz', wpis),
    haslaUsun: (id) => ipcRenderer.invoke('hasla:usun', id),

    // --- Subskrypcje zdarzen (na zywo) -------------------------------------------
    naPobierania: (funkcja) => {
      ipcRenderer.on('pobierania:zmiana', (_zd, lista) => funkcja(lista));
    },
    naZakladki: (funkcja) => {
      ipcRenderer.on('zakladki:zmiana', (_zd, lista) => funkcja(lista));
    },
  });
} else if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  // ===========================================================================
  // AGENT HASEL dla stron WWW.
  //
  // BEZPIECZENSTWO: agent zyje w IZOLOWANYM swiecie preloadu. NIE eksponuje
  // zadnego API do glownego swiata strony (brak contextBridge tutaj) - skrypty
  // strony nie widza ipcRenderer ani metod agenta. Agent czyta wartosci pol
  // formularza (te i tak sa w DOM), a decyzje o zapisie/uzupelnieniu podejmuje
  // proces glowny na podstawie RZECZYWISTEGO adresu ramki (nie danych strony).
  // Autouzupelnienie i propozycja zapisu wymagaja swiadomej akcji uzytkownika.
  // ===========================================================================
  const PREFIKS = 'danaco-lynx-hasla';

  function znajdzPolaLogowania(korzen = document) {
    const hasloEl = korzen.querySelector('input[type="password"]');
    if (!hasloEl) return null;
    const form = hasloEl.form || korzen;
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

  // --- Autouzupelnienie (na swiadomy wybor uzytkownika) ----------------------
  async function zaproponujAutouzupelnienie() {
    const pola = znajdzPolaLogowania();
    if (!pola) return;
    let info;
    try { info = await ipcRenderer.invoke('hasla:dla-biezacej'); } catch { return; }
    if (!info || !info.wpisy || info.wpisy.length === 0) return;
    const login = info.wpisy[0].login || '(bez loginu)';
    pokazBanner('Danaco Lynx: wypelnic zapisane dane logowania dla ' + info.domena +
      ' (' + login + ')?', [
      { tekst: 'Nie teraz' },
      { tekst: 'Wypelnij', glowny: true, akcja: async () => {
        let dane;
        try { dane = await ipcRenderer.invoke('hasla:wypelnij', info.wpisy[0].id); } catch { return; }
        if (!dane || !dane.ok) return;
        if (dane.ostrzezenieDomeny) {
          pokazBanner('UWAGA: zapisane dane pochodza z innej domeny niz biezaca. ' +
            'Nie wypelniono automatycznie - sprawdz adres strony.', [{ tekst: 'OK', glowny: true }]);
          return;
        }
        if (pola.loginEl && dane.login) {
          pola.loginEl.value = dane.login;
          pola.loginEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
        pola.hasloEl.value = dane.haslo;
        pola.hasloEl.dispatchEvent(new Event('input', { bubbles: true }));
      } },
    ]);
  }

  // --- Propozycja zapisu po wyslaniu formularza ------------------------------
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
        // Pokaz propozycje PO nawigacji nie zawsze zdazy - dlatego od razu.
        setTimeout(() => pokazBanner('Danaco Lynx: zapisac dane logowania dla ' +
          window.location.hostname + '?', [
          { tekst: 'Nie zapisuj' },
          { tekst: 'Zapisz', glowny: true, akcja: () => {
            ipcRenderer.invoke('hasla:zaproponuj-zapis', { login, haslo }).catch(() => {});
          } },
        ]), 0);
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
