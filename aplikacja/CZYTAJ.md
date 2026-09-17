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
npm test                       # 160 sprawdzeń, cały pakiet nieinteraktywny

# w działającej przeglądarce (--remote-debugging-port=9222)
python3 test/przeglad-powloki.py   # 52 sprawdzenia funkcji
python3 test/przeglad-stron.py     # 23 strony lynx://
python3 test/uchwyt-podzialu.py    # uchwyt proporcji widoku dzielonego
python3 test/kafle-pulpitu.py      # własne kafle strony startowej
python3 test/poczta-pulpitu.py     # podgląd skrzynki na pulpicie
python3 test/kalendarz-pulpitu.py   # kafel kalendarza na pulpicie
python3 test/odsylacz-strony.py     # kopiowanie strony jako [tytuł](adres)
python3 test/pasek-zakladek.py     # przeciąganie zakładek na pasku
python3 test/szukanie-ustawien.py  # szukanie w ustawieniach
python3 test/kosz-na-starcie.py    # ostatnio zamknięte na stronie startowej
python3 test/podpowiedzi-omniboksu.py # notatki i lista do przeczytania w omniboksie
python3 test/zwijanie-grup.py      # zwijanie grupy kart w pasku
python3 test/rozmowa-do-notatki.py # zapis rozmowy AI do notatnika
python3 test/spis-nawigacji.py     # spis pod prawym przyciskiem strzałek
python3 test/zgloszenie-pobrania.py # zgłoszenie końca pobierania
python3 test/otwarcie-pliku.py     # plik z dysku w karcie (Ctrl+O, upuszczenie)
python3 test/czytnik-pdf.py        # PDF otwiera się w karcie, nie w pobraniach
python3 test/pasek-kart.py         # kółko myszy i zamykanie kart na lewo
python3 test/zakres-historii.py    # zakres dat na stronie historii
python3 test/czytnik-wyglad.py     # krój i szerokość kolumny w czytniku
python3 test/spis-powiekszen.py    # zapamiętane powiększenia witryn
python3 test/menedzer-zadan.py     # przejście do karty i jej zamknięcie
python3 test/paleta-przestrzeni.py # przestrzenie robocze w palecie poleceń
python3 test/spis-kart-odsylacze.py # karty jako lista odsyłaczy Markdown
python3 test/kafel-notatnika.py    # kafel notatnika na pulpicie
python3 test/audyt-pustych-stron.py # stany puste 23 stron lynx://
python3 test/audyt-szerokosci-stron.py # brak przewijania w poziomie przy 620 px
python3 test/audyt-szerokosci-powloki.py # powłoka zwężona do 700 px
python3 test/audyt-fokusu-powloki.py # reguła fokusu dla każdego formantu
python3 test/audyt-fokusu-stron.py  # to samo na 23 stronach lynx://
python3 test/audyt-konsoli.py      # błędy i ostrzeżenia konsoli
python3 test/audyt-kontrastu.py    # kontrast powłoki, oba motywy
python3 test/audyt-kontrastu-stron.py   # kontrast 20 stron lynx://
python3 test/audyt-dostepnosci-stron.py # dostepnosc klawiaturowa 23 stron
python3 test/audyt-dostepnosci-powloki.py # dostępność powłoki w 7 stanach
#   inny port niż 9222: LYNX_PORT=9444 python3 test/…  (np. zbudowany pakiet)

# wszystko naraz na drzewie źródeł (sam podnosi Electrona pod Xvfb):
app/test/sprawdz-drzewo.sh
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

## Co doszło 17.09.2026

- **Konta własne z personalizacją** — każde konto ma własne zakładki, historię,
  hasła i przestrzenie (osobny katalog i osobna sesja Chromium), a do tego
  barwę akcentu, barwy sześciu elementów powłoki, wstążkę narzędzi, układ kart
  i usypianie oraz własne kafle i widżety pulpitu.
- **Pulpit z integracjami** — pogoda (open-meteo), podgląd skrzynki (licznik
  i nagłówki ostatnich wiadomości z własnego źródła JSON), szybkie wybieranie
  YouTube z polem szukania i ostatnimi filmami, dostępność usług Danaco.
- **Menu podręczne prawego przycisku** — w stronie i w powłoce; odsyłacz można
  otworzyć w widoku dzielonym, stronę zapisać na dysk (`Ctrl+S`), do PDF,
  wydrukować, zrzucić i dodać do zakładek, a wideo puścić w obrazie w obrazie.
- **Dok narzędzi strony** — konsola z wierszem poleceń, podgląd sieci i magazyn
  strony, tryb offline, DevTools i „zbadaj element".
- **Rozszerzenia do użycia, nie tylko do włączenia** — przycisk akcji na pasku,
  strona opcji, instalacja z archiwum `.zip` i `.crx`.
- **Tarcza z subskrypcją listy domen** (hosts, goły spis, `||domena^`) obok
  listy wbudowanej i domen własnych, z bilansem przeżywającym restart.
- **Wyszukiwarki własne** z kluczem działającym jako skrót omniboksu.
- **Historia z klawiatury** — Enter i Ctrl/Shift otwierają wpis (także w nowej
  karcie), Delete usuwa z możliwością cofnięcia, czyszczenie pyta o zgodę.
- **Pytania o decyzję nie znikają** — zgoda na uprawnienie strony i propozycja
  zapisu hasła czekają na odpowiedź, nie na upływ czasu.
- **Przełącznik kont pod przyciskiem konta**, favikony na pasku zakładek,
  podpowiedzi omniboksu z otwartymi kartami, nagłówki żądań w podglądzie sieci,
  decyzje uprawnień pod kłódką, filtry na listach pobrań i zrzutów oraz
  przywrócenie ustawień domyślnych.
- **Token rdzenia AI poza kodem** — pole ustawień, zmienna `LYNX_AI_TOKEN`,
  plik profilu albo plik wydania wstrzykiwany przy budowie pakietu.

## Czego przeglądarka NIE robi

- **Nie synchronizuje danych między urządzeniami.** Przeniesienie profilu jest
  ręczne, plikiem z `lynx://ustawienia` → Dane przeglądania. Plik nie zawiera
  haseł ani tokenów.
- **Nie wysyła treści stron do modelu bez polecenia.** Kontekst idzie wyłącznie
  po użyciu narzędzia panelu albo po włączeniu przycisku kontekstu.
- **Nie zapisuje haseł bez szyfrowania systemowego.** Przy braku keyringa moduł
  odmawia zapisu, zamiast trzymać hasło jawnym tekstem.

## Stan na 17.09.2026

Repozytorium prowadzi **jedno** drzewo: 0.2.0 w `/srv/danaco/danaco-lynx/aplikacja`.
Wcześniejsze drzewo 0.1.0 i równoległa kopia robocza zostały scalone; wersja 0.1.0
pozostaje osiągalna w commicie bazowym historii git.

Usługa `danaco-lynx-ai` jest **zainstalowana i włączona** w systemd — port 8791
nasłuchuje, panel pokazuje cztery tory. Protokół wdrożenia na stacje robocze:
`dokumentacja/WDROZENIE-0.2.0.md`.

Weryfikacja (17.09.2026): `npm test` — 13 zestawów, `przeglad-narzedzi.py` 99/0,
`przeglad-powloki.py` 52/0, `przeglad-stron.py` 23/23, przeglądy funkcji
`uchwyt-podzialu.py` 11/0, `spis-nawigacji.py` 6/0, `siec-menu.py` 5/0,
`menu-zakladek.py` 6/0, `kafle-pulpitu.py` 7/0, `poczta-pulpitu.py` 9/0,
`otwarcie-pliku.py` 7/0, `czytnik-pdf.py` 4/0, `pasek-kart.py` 5/0, `zakres-historii.py` 6/0,
`czytnik-wyglad.py` 7/0, `spis-powiekszen.py` 5/0, `menedzer-zadan.py` 4/0, `paleta-przestrzeni.py` 3/0, `spis-kart-odsylacze.py` 7/0, `kafel-notatnika.py` 4/0, audyt konsoli powłoki
i 23 stron bez błędów i ostrzeżeń, audyt stanów pustych i audyt szerokości 23 stron bez uwag,
audyt dostępności powłoki 214 formantów i stron 194 formanty bez usterki,
audyt kontrastu 1454 węzłów stron i 36 pomiarów powłoki na progu WCAG AA.
Te same przeglądy przechodzi
**zbudowany pakiet** (`wydania/…-20260917t.AppImage`) — sprawdzany jednym
poleceniem `app/test/sprawdz-pakiet.sh <AppImage> <deb> <port>`.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
