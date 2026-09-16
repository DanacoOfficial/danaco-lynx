// Dopasowanie tekstu odporne na brak polskich znakow: "skroty" ma znalezc
// "Skroty klawiszowe".

export function znormalizuj(tekst) {
  return String(tekst || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase();
}

/** Pusta fraza pasuje do wszystkiego. */
export function pasuje(tekst, fraza) {
  const szukane = znormalizuj(fraza).trim();
  if (!szukane) return true;
  return znormalizuj(tekst).includes(szukane);
}
