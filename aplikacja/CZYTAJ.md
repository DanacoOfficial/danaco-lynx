---
name: danaco-lynx-czytaj
description: >-
  Punkt wejścia do projektu Danaco Lynx 0.2.0 — firmowej przeglądarki Grupy Danaco
  z modułem AI na czterech kontach. Co gdzie leży, jak uruchomić, jak sprawdzić,
  co zostało do wykonania.
product: Danaco Core CRS
version: v0.2.0
date: 04.09.2026
mark: Danaco Core CRS
---

# Danaco Lynx

Firmowa przeglądarka Grupy Danaco: powłoka na silniku Chromium przez Electron 37,
z wbudowanym **modułem Danaco AI** pracującym na **czterech kontach
subskrypcyjnych jednocześnie**.

## Od czego zacząć

| Chcę… | Czytam |
|---|---|
| zrozumieć, jak to jest zbudowane | `dokumentacja/ARCHITEKTURA.md` |
| uruchomić, zbudować albo sprawdzić | `dokumentacja/URUCHOMIENIE.md` |
| wdrożyć wydanie 0.2.0 | `dokumentacja/WDROZENIE-0.2.0.md` |
| poznać rdzeń modułu AI | `/opt/danaco/lynx-ai/CZYTAJ.md` |
| sprawdzić decyzję licencyjną wtyczek | `DECYZJA-LICENCJA-ECE.md` |

## Co jest w katalogu

```
app/              kod aplikacji (pakiet npm danaco-lynx)
  ui/             powłoka, tokeny marki, 20 stron lynx://
  test/           testy modułów i skrypty przeglądowe
dokumentacja/     architektura, uruchomienie, protokół wdrożenia
wydania/          pakiety instalacyjne i sumy kontrolne
```

Rdzeń modułu AI to **osobna usługa**: `/opt/danaco/lynx-ai` (port 8791).
Bez niej przeglądarka działa, ale panel Danaco AI pokazuje `offline`.

## Szybkie sprawdzenie

```bash
cd app
npm test                       # moduły, hasła, rozszerzenia
node test/pobierania.test.js    # wznawianie przerwanych pobrań
node test/zakladki-pliki.test.js  # wymiana zakładek z innymi przeglądarkami

# w działającej przeglądarce (--remote-debugging-port=9222)
python3 test/przeglad-powloki.py   # 48 sprawdzeń funkcji
python3 test/przeglad-stron.py     # 20 stron lynx://
```

Rdzeń AI: `cd /opt/danaco/lynx-ai && ./smoke_test.py` (13 sprawdzeń, bez
zużycia subskrypcji).

## Co doszło 04.09.2026

- **Wznawianie przerwanych pobrań** — także po restarcie i po awarii.
- **`lynx://dane-witryn`** — kto trzyma ciasteczka i magazyny, usuwanie per witryna.
- **`lynx://zadania`** — pamięć i procesor każdej karty (Shift+Esc).
- **`lynx://ai`** — stan rdzenia i czterech torów kont.
- **Wymiana zakładek** z Chrome, Firefox i Edge (format Netscape).
- **Skróty wyszukiwarek w omniboksie** — `lex`, `g`, `dd`, `b`, `br`, `sp`.
- **Sesja przeżywa awarię** — migawka co 30 s, plus „Przywróć poprzednią sesję".

## Czego przeglądarka NIE robi

- **Nie synchronizuje danych między urządzeniami.** Przeniesienie profilu jest
  ręczne, plikiem z `lynx://ustawienia` → Dane przeglądania. Plik nie zawiera
  haseł ani tokenów.
- **Nie wysyła treści stron do modelu bez polecenia.** Kontekst idzie wyłącznie
  po użyciu narzędzia panelu albo po włączeniu przycisku kontekstu.
- **Nie zapisuje haseł bez szyfrowania systemowego.** Przy braku keyringa moduł
  odmawia zapisu, zamiast trzymać hasło jawnym tekstem.

## Stan na 04.09.2026

Kod i pakiety 0.2.0 są gotowe i sprawdzone w `/opt/danaco/lynx-test`.
**Produkcja `/opt/danaco/lynx` pozostaje na 0.1.0** — przepięcie i instalacja
usługi `danaco-lynx-ai` w systemd wymagają uprawnień roota i czekają na
Operatora; polecenia są w `dokumentacja/WDROZENIE-0.2.0.md`.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
