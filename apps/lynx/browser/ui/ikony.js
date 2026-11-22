// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - jedna biblioteka ikon powloki.
// Do tej pory kazdy przycisk mial wlasny znak Unicode (+, ⌄, ⟳, ⛨, 🗒), wiec
// ikony mialy rozna grubosc, rozny rozmiar i - na Windows - rozny krój: czesc
// rysowala sie jako emoji. Tutaj sa rysowane jednym stylem: siatka 24 px,
// obrys 1.6 px w kolorze tekstu, bez wypelnien i bez plikow z sieci.
'use strict';

/** Sciezki ikon: klucz -> zawartosc <svg> (bez samego znacznika svg). */
export const IKONY = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  konto: '<circle cx="12" cy="8" r="3.2"/><path d="M5.5 19c.8-3.2 3.3-4.8 6.5-4.8s5.7 1.6 6.5 4.8"/>',
  strzalka_dol: '<path d="M6 9.5 12 15.5 18 9.5"/>',
  wstecz: '<path d="M14.5 6 8.5 12l6 6"/>',
  dalej: '<path d="M9.5 6l6 6-6 6"/>',
  odswiez: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4.5V9h-4.5"/>',
  dom: '<path d="M4 10.5 12 4l8 6.5"/><path d="M6.5 9.8V19h11V9.8"/><path d="M10 19v-4.5h4V19"/>',
  szukaj: '<circle cx="11" cy="11" r="5.5"/><path d="M15.2 15.2 19.5 19.5"/>',
  podzial: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M12 5v14"/>',
  zrzut: '<rect x="3.5" y="6.5" width="17" height="12" rx="2"/><circle cx="12" cy="12.5" r="3.2"/><path d="M9 6.5l1.2-2h3.6l1.2 2"/>',
  notatka: '<path d="M5 19.5V6a1.5 1.5 0 0 1 1.5-1.5H15L19 8.5v11a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19.5z"/><path d="M14.5 4.5V9H19"/><path d="M8.5 13h7M8.5 16.5h5"/>',
  olowek: '<path d="M4.5 19.5h3.2L18 9.2a1.6 1.6 0 0 0 0-2.3l-.9-.9a1.6 1.6 0 0 0-2.3 0L4.5 16.3z"/><path d="M13.8 7.2l3 3"/>',
  pobieranie: '<path d="M12 4.5v10"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/>',
  tarcza: '<path d="M12 4.2 19 6.6v5.1c0 4-2.8 6.9-7 8.1-4.2-1.2-7-4.1-7-8.1V6.6z"/>',
  menu: '<circle cx="12" cy="6" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="18" r="1.3"/>',
  gora: '<path d="M12 18.5v-13"/><path d="M6.5 11 12 5.5 17.5 11"/>',
  dol: '<path d="M12 5.5v13"/><path d="M6.5 13 12 18.5 17.5 13"/>',
  zamknij: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  gwiazdka: '<path d="M12 4.8 14.2 9.4l5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 10.1l5-.7z"/>',
  czytnik: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M7.5 9.5h9M7.5 12.5h9M7.5 15.5h6"/>',
  mikrofon: '<rect x="9.5" y="4" width="5" height="9.5" rx="2.5"/><path d="M6 12a6 6 0 0 0 12 0"/><path d="M12 18v2"/>',
  kontekst: '<rect x="4.5" y="4.5" width="15" height="15" rx="2"/><path d="M8 9h8M8 12.5h8M8 16h4.5"/>',
  klodka_zamknieta: '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  klodka_otwarta: '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6"/>',
  ostrzezenie: '<path d="M12 4.8 20 19H4z"/><path d="M12 10v4"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/>',
  lokalna: '<rect x="4.5" y="5.5" width="15" height="13" rx="2"/><path d="M8 9.5h8M8 13h5"/>',
  nieznana: '<circle cx="12" cy="12" r="7.5"/><path d="M9.8 9.8a2.2 2.2 0 1 1 2.9 2.1c-.5.2-.7.6-.7 1.1v.6"/><circle cx="12" cy="16.4" r=".9" fill="currentColor" stroke="none"/>',
  nowa_rozmowa: '<path d="M4.5 16.5V7a1.5 1.5 0 0 1 1.5-1.5h12A1.5 1.5 0 0 1 19.5 7v7a1.5 1.5 0 0 1-1.5 1.5H9l-4.5 3.5z"/><path d="M12 8.5v4M10 10.5h4"/>',
};

/**
 * Wstawia ikone do przycisku, zostawiajac jego etykiety (title, aria-label)
 * i ewentualna odznake. Tekstowy znak zastepczy znika.
 */
export function ustawIkone(wezel, nazwa) {
  if (!wezel || !IKONY[nazwa]) return false;
  const odznaka = wezel.querySelector('.odznaka');
  wezel.textContent = '';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ik');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = IKONY[nazwa];
  wezel.appendChild(svg);
  if (odznaka) wezel.appendChild(odznaka);
  return true;
}

/** Podmienia ikony wszystkich formantow ze spisu {id: nazwa}. */
export function ustawIkony(spis) {
  let ile = 0;
  for (const [id, nazwa] of Object.entries(spis)) {
    if (ustawIkone(document.getElementById(id), nazwa)) ile += 1;
  }
  return ile;
}
