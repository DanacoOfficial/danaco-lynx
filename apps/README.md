<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# danaco-lynx/repository/apps — aplikacje projektu

## Cel
Katalog `apps/` monorepo `danaco-lynx`: aplikacje projektu (`apps/<produkt>/<aplikacja>`).

## Kto korzysta
Budowa wydania (`deploy/steps/build`), sesje rozwoju.

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | Danaco Agent (G3) | tak |
| `lynx/` | produkt `lynx`: `CZYTAJ.md`, `browser/` (Danaco Lynx - firmowa przegladarka internetowa na silniku Chromium (Electron) z modulem Danaco AI na czterech kontach subskrypcyjnych. (package.json)) | sesje rozwoju | tak |

## Sprzątanie
Zawartość zarządzana przez git; zmiany przez commit w repozytorium projektu. Pozycję spoza wykazu dopisuje ten, kto ją zakłada.
