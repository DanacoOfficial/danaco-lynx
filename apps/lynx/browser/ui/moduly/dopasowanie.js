// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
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
