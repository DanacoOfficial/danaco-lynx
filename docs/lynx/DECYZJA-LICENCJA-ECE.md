<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Decyzja licencyjna — biblioteka electron-chrome-extensions w Danaco Lynx

Data decyzji: 2026-07-30 · Decydent: Operator (Właściciel Danaco Group),
tablica Wymiana, zadanie z3, odpowiedź: „wersja A (dlatego ze bedzie
uzytkowana wylacznie w granicach holdingu)".

## Treść decyzji
Warstwa `chrome.*` (biblioteka `electron-chrome-extensions` 4.9.0, podwójna
licencja LICENSE-GPL / LICENSE-PATRON.md) jest używana w Danaco Lynx na
podstawie licencji **GPL-3.0**.

## Podstawa i warunek brzegowy
- Obowiązki GPL-3.0 (udostępnienie źródeł, copyleft) powstają przy
  ROZPOWSZECHNIANIU programu (conveying) poza podmiot licencjobiorcy.
- Danaco Lynx jest narzędziem WEWNĘTRZNYM holdingu Danaco i NIE JEST
  rozpowszechniany na zewnątrz — stąd brak obowiązku publikacji źródeł.
- WARUNEK: gdyby Lynx miał kiedykolwiek zostać przekazany podmiotom spoza
  holdingu (klientom, partnerom, publicznie), decyzję licencyjną należy
  PONOWNIE otworzyć (opcje: zgodność całości z GPL-3.0 albo Patron License).

## Wdrożenie techniczne
- app/rozszerzenia.js: domyślna wartość `license` = 'GPL-3.0'
  (nadpisywalna zmienną środowiskową LYNX_ECE_LICENSE); kopia zapasowa:
  rozszerzenia.js.bak-z3-licencja-20260730.
- Tor natywny MV3 pozostaje torem podstawowym; warstwa chrome.* jest
  uzupełnieniem zgodności z rozszerzeniami Chrome.
