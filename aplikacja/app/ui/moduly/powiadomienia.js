// Powiadomienia powloki: krotki komunikat w rogu, znika sam.
const CZAS_MS = 4200;
const MAKS_JEDNOCZESNIE = 4;

let pojemnik = null;

export function inicjuj(wezel) { pojemnik = wezel; }

export function pokaz(tekst, rodzaj) {
  if (!pojemnik || !tekst) return;
  while (pojemnik.children.length >= MAKS_JEDNOCZESNIE) {
    pojemnik.removeChild(pojemnik.firstChild);
  }
  const wezel = document.createElement('div');
  wezel.className = 'powiadomienie' + (rodzaj && rodzaj !== 'zwykle' ? ' ' + rodzaj : '');
  wezel.textContent = tekst;
  pojemnik.appendChild(wezel);
  setTimeout(() => { if (wezel.parentNode) wezel.parentNode.removeChild(wezel); }, CZAS_MS);
}
