// =============================================================================
// Danaco Lynx - preload powloki UI (pasek kart / omnibox / panel E-Administratora)
// Jedyny most miedzy rendererem UI a procesem glownym (contextBridge).
// BEZPIECZENSTWO: contextIsolation=true, nodeIntegration=false; udostepniamy
// wylacznie waska, jawnie zdefiniowana powierzchnie API.
// =============================================================================
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lynx', {
  // --- Karty -----------------------------------------------------------------
  nowaKarta: (url) => ipcRenderer.invoke('karta:nowa', url),
  zamknijKarte: (id) => ipcRenderer.invoke('karta:zamknij', id),
  przelaczKarte: (id) => ipcRenderer.invoke('karta:przelacz', id),
  nawiguj: (tekst) => ipcRenderer.invoke('karta:nawiguj', tekst),
  wstecz: () => ipcRenderer.invoke('karta:wstecz'),
  dalej: () => ipcRenderer.invoke('karta:dalej'),
  odswiez: () => ipcRenderer.invoke('karta:odswiez'),

  // --- Panel E-Administratora ---------------------------------------------------
  przelaczPanel: () => ipcRenderer.invoke('panel:przelacz'),
  stanPanelu: () => ipcRenderer.invoke('panel:stan'),

  // --- Rdzen e-Administratora (danaco-eadmin-core, WebSocket przez main) ----------
  // Socket zyje w procesie glownym; renderer steruje przez IPC i sluchazdarzen.
  eadmin: {
    polecenie: (tekst, katalog) => ipcRenderer.invoke('eadmin:polecenie', tekst, katalog),
    stop: () => ipcRenderer.invoke('eadmin:stop'),
    stan: () => ipcRenderer.invoke('eadmin:stan'),
    historia: () => ipcRenderer.invoke('eadmin:historia'),
    pamiec: (akcja, nazwa) => ipcRenderer.invoke('eadmin:pamiec', akcja, nazwa),
    polacz: () => ipcRenderer.invoke('eadmin:polacz'),
    stanPolaczenia: () => ipcRenderer.invoke('eadmin:stan-polaczenia'),
    naZdarzenie: (funkcja) => {
      ipcRenderer.on('eadmin:zdarzenie', (_zd, zdarzenie) => funkcja(zdarzenie));
    },
  },

  // --- Ustawienia ----------------------------------------------------------------
  pobierzUstawienia: () => ipcRenderer.invoke('ustawienia:pobierz'),
  zapiszUstawienia: (czesc) => ipcRenderer.invoke('ustawienia:zapisz', czesc),

  // --- Certyfikaty -----------------------------------------------------------------
  listaWyjatkowCert: () => ipcRenderer.invoke('cert:lista-wyjatkow'),

  // --- Zakladki (pasek zakladek + gwiazdka w pasku adresu) --------------------------
  listaZakladek: () => ipcRenderer.invoke('zakladki:lista'),
  przelaczZakladke: () => ipcRenderer.invoke('zakladki:przelacz-aktywna'),
  usunZakladke: (id) => ipcRenderer.invoke('zakladki:usun', id),

  // --- Subskrypcje zdarzen z procesu glownego --------------------------------------
  naKarty: (funkcja) => {
    ipcRenderer.on('ui:karty', (_zd, lista) => funkcja(lista));
  },
  naPanel: (funkcja) => {
    ipcRenderer.on('ui:panel', (_zd, stan) => funkcja(stan));
  },
  naZakladki: (funkcja) => {
    ipcRenderer.on('zakladki:zmiana', (_zd, lista) => funkcja(lista));
  },
  naUstawienia: (funkcja) => {
    ipcRenderer.on('ui:ustawienia-zmiana', (_zd, ust) => funkcja(ust));
  },
});
