---
name: danaco-lynx-czytaj
description: >-
  Punkt wejścia do projektu Danaco Lynx 0.2.0 — firmowej przeglądarki Grupy Danaco
  z modułem AI na czterech kontach. Co gdzie leży, jak uruchomić, jak sprawdzić,
  co zostało do wykonania.
product: Danaco Core CRS
version: v0.2.0
date: 16.09.2026
mark: Danaco Core CRS
---

# Danaco Lynx

Firmowa przeglądarka Grupy Danaco: powłoka na silniku Chromium przez Electron 41,
z wbudowanym **modułem Danaco AI** pracującym na **czterech kontach
subskrypcyjnych jednocześnie**.

## Od czego zacząć

| Chcę… | Czytam |
|---|---|
| zrozumieć, jak to jest zbudowane | `dokumentacja/ARCHITEKTURA.md` |
| uruchomić, zbudować albo sprawdzić | `dokumentacja/URUCHOMIENIE.md` |
| wdrożyć wydanie 0.2.0 | `dokumentacja/WDROZENIE-0.2.0.md` |
| poznać rdzeń modułu AI | `/srv/danaco/danaco-lynx/ai/CZYTAJ.md` |
| sprawdzić decyzję licencyjną wtyczek | `DECYZJA-LICENCJA-ECE.md` |

## Co jest w katalogu

```
app/              kod aplikacji (pakiet npm danaco-lynx)
  ui/             powłoka, tokeny marki, 20 stron lynx://
  test/           testy modułów i skrypty przeglądowe
dokumentacja/     architektura, uruchomienie, protokół wdrożenia
wydania/          pakiety instalacyjne i sumy kontrolne
```

Rdzeń modułu AI to **osobna usługa**: `/srv/danaco/danaco-lynx/ai` (port 8791).
Bez niej przeglądarka działa, ale panel Danaco AI pokazuje `offline`.

## Szybkie sprawdzenie

```bash
cd app
npm install                    # przy pierwszym uruchomieniu
npm test                       # 82 sprawdzenia, cały pakiet nieinteraktywny

# w działającej przeglądarce (--remote-debugging-port=9222)
python3 test/przeglad-powloki.py   # 52 sprawdzenia funkcji
python3 test/przeglad-stron.py     # 20 stron lynx://
python3 test/audyt-konsoli.py      # błędy i ostrzeżenia konsoli
python3 test/audyt-kontrastu.py    # kontrast powłoki, oba motywy
python3 test/audyt-kontrastu-stron.py   # kontrast 20 stron lynx://
python3 test/audyt-dostepnosci-stron.py # dostepnosc klawiaturowa 20 stron
#   inny port niż 9222: LYNX_PORT=9444 python3 test/…  (np. zbudowany pakiet)
#   audyt stron puszczać PO przeglądzie powłoki — na świeżym profilu część
#   elementów (odznaki, wpisy, kafle) jeszcze nie istnieje
```

Rdzeń AI: `cd /srv/danaco/danaco-lynx/ai && ./smoke_test.py` (13 sprawdzeń, bez
zużycia subskrypcji).

## Co doszło 04.09.2026

- **Wznawianie przerwanych pobrań** — także po restarcie i po awarii.
- **`lynx://dane-witryn`** — kto trzyma ciasteczka i magazyny, usuwanie per witryna.
- **`lynx://zadania`** — pamięć i procesor każdej karty (Shift+Esc).
- **`lynx://ai`** — stan rdzenia i czterech torów kont.
- **Wymiana zakładek** z Chrome, Firefox i Edge (format Netscape).
- **Skróty wyszukiwarek w omniboksie** — `lex`, `g`, `dd`, `b`, `br`, `sp`.
- **Sesja przeżywa awarię** — migawka co 30 s, plus „Przywróć poprzednią sesję".

## Co doszło 16.09.2026

- **Wykrywanie treści mieszanej** — strona po https dociągająca zasoby po http
  nie pokazuje się już jako bezpieczna; kłódka rozróżnia treść aktywną
  (skrypt, arkusz, ramka) od biernej (obraz, czcionka), a panel wymienia hosty.
- **Materiał mTLS poza instalatorem** — klucz prywatny klienta nie jedzie już
  w AppImage ani w pakiecie NSIS; wskazuje się go per stacja.
- **Stany puste powłoki** — strona startowa na świeżym profilu pokazuje
  „Pierwsze kroki", pusty wątek panelu AI opisuje narzędzia kontekstu strony,
  a pasek zakładek bez zakładek zwija się zamiast zajmować wiersz.
- **Rdzeń AI jako usługa systemd** — `danaco-lynx-ai.service` zainstalowany
  i włączony; bez niego panel stoi na „ŁĄCZENIE…" bez czterech torów.
- **Kontrast całego interfejsu na progu WCAG AA** w obu motywach — powłoki
  i 20 stron wewnętrznych — pilnowany dwoma audytami.
- **Przełącznik kont z klawiatury i dla czytnika ekranu** — strzałki, Home, End,
  `aria-selected`, roving tabindex.
- **Kłódka pokazuje stan połączenia** (wcześniej zawsze znak zapytania)
  i rozpoznaje treść mieszaną, z treścią aktywną ważniejszą od wyjątku
  certyfikatu.
- **Polskie znaki w tekście interfejsu** — etykiety, komunikaty i podpowiedzi.

## Czego przeglądarka NIE robi

- **Nie synchronizuje danych między urządzeniami.** Przeniesienie profilu jest
  ręczne, plikiem z `lynx://ustawienia` → Dane przeglądania. Plik nie zawiera
  haseł ani tokenów.
- **Nie wysyła treści stron do modelu bez polecenia.** Kontekst idzie wyłącznie
  po użyciu narzędzia panelu albo po włączeniu przycisku kontekstu.
- **Nie zapisuje haseł bez szyfrowania systemowego.** Przy braku keyringa moduł
  odmawia zapisu, zamiast trzymać hasło jawnym tekstem.

## Stan na 16.09.2026

Repozytorium prowadzi **jedno** drzewo: 0.2.0 w `/srv/danaco/danaco-lynx/aplikacja`.
Wcześniejsze drzewo 0.1.0 i równoległa kopia robocza zostały scalone; wersja 0.1.0
pozostaje osiągalna w commicie bazowym historii git.

Usługa `danaco-lynx-ai` jest **zainstalowana i włączona** w systemd — port 8791
nasłuchuje, panel pokazuje cztery tory. Protokół wdrożenia na stacje robocze:
`dokumentacja/WDROZENIE-0.2.0.md`.

Weryfikacja: 82 sprawdzenia `npm test`, 52 sprawdzenia przeglądu powłoki,
20 stron `lynx://`, audyt konsoli bez błędów i ostrzeżeń, smoke-test rdzenia AI.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
