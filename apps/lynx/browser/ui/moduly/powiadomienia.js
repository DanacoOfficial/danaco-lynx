// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Powiadomienia powloki: krotki komunikat w rogu, znika sam.
const CZAS_MS = 4200;
const MAKS_JEDNOCZESNIE = 4;

let pojemnik = null;

export function inicjuj(wezel) { pojemnik = wezel; }

export function pokaz(tekst, rodzaj) {
  if (!pojemnik || !tekst) return;
  // Pytania wymagajace decyzji (uprawnienie strony, zapis hasla) sa oznaczone
  // jako trwale i NIE licza sie do limitu: wczesniej cztery kolejne zwykle
  // powiadomienia wypychaly nierozstrzygniete pytanie z ekranu (audyt 16.09.2026).
  const usuwalne = () => Array.from(pojemnik.children).filter((w) => !w.dataset.trwale);
  while (usuwalne().length >= MAKS_JEDNOCZESNIE) {
    pojemnik.removeChild(usuwalne()[0]);
  }
  const wezel = document.createElement('div');
  wezel.className = 'powiadomienie' + (rodzaj && rodzaj !== 'zwykle' ? ' ' + rodzaj : '');
  wezel.textContent = tekst;
  pojemnik.appendChild(wezel);
  setTimeout(() => { if (wezel.parentNode) wezel.parentNode.removeChild(wezel); }, CZAS_MS);
}
