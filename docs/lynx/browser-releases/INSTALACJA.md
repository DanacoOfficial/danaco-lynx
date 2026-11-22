---
name: danaco-lynx-instalacja-020
description: >-
  Instalacja przeglądarki Danaco Lynx 0.2.0 na stacji roboczej: pakiety,
  weryfikacja sum kontrolnych, wymóg tunelu WireGuard, moduł Danaco AI.
product: Danaco Core CRS
version: v0.2.0
date: 17.09.2026
mark: Danaco Core CRS
---
<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->

# Danaco Lynx 0.2.0 — instalacja (wydanie 2026-09-17)

Pakiety w tym katalogu. Weryfikacja: `sha256sum -c SHA256SUMS-20260917t.txt`.

| Plik | System |
|---|---|
| `Danaco-Lynx-0.2.0-linux-x64-20260917t.AppImage` | Linux x64 (uniwersalny) |
| `danaco-lynx_0.2.0_amd64_20260917t.deb` | Debian/Ubuntu x64 |
| `Danaco-Lynx-0.2.0-win-x64-setup-20260917t.exe` | Windows x64 |

## Linux — AppImage

```bash
chmod +x Danaco-Lynx-0.2.0-linux-x64-20260917t.AppImage
./Danaco-Lynx-0.2.0-linux-x64-20260917t.AppImage
```

Na maszynie bez FUSE dodaj `--appimage-extract-and-run` jako **pierwszą** flagę.

## Linux — deb

```bash
sudo apt install ./danaco-lynx_0.2.0_amd64_20260917t.deb
```

Aplikacja pojawi się w menu jako „Danaco Lynx" (polecenie `danaco-lynx`).

## Co nowego w wydaniu 2026-09-17

- **PDF otwiera się w karcie**, a nie w pobraniach — wbudowany czytnik
  Chromium (wcześniej wyłączony).
- **Plik z dysku otwiera się w karcie** — `Ctrl+O`, pozycja „Otwórz plik…"
  w menu Plik albo upuszczenie pliku na pasek powłoki (do pięciu naraz).
- **Własny katalog pobranych plików** i opcjonalne pytanie o miejsce zapisu
  przy każdym pobraniu (ustawienia → Pobieranie).
- **Menu podręczne odsyłacza** odkłada adres wprost do zakładek albo na listę
  do przeczytania; zaznaczenie da się przetłumaczyć w panelu Danaco AI
  i skopiować jako cytat z odsyłaczem do źródła.
- **Notatka zapisuje się jako plik `.md`** — nagłówek, źródło, data, etykiety
  i treść, gotowe do wklejenia do pisma.
- **Historia filtruje zakresem dat** — ten sam filtr trafia do arkusza CSV.
- **Pasek kart pod myszą**: kółko przechodzi między kartami, menu podręczne
  zamyka też karty na lewo od wskazanej, a duplikaty zamyka jedno polecenie.
- **Tryb czytnika pamięta wygląd** (rozmiar pisma, krój, szerokość kolumny),
  a strona danych witryn pokazuje **spis zapamiętanych powiększeń** z opcją
  zdjęcia każdego z nich.
- **Skrzynka na pulpicie ma przycisk „Odśwież"**, kalendarz i prognozę
  godzinową, a strona startowa — własne kafle przeciągane myszą.

## Co nowego w wydaniu 2026-09-16

- **Silnik podniesiony z Electrona 37 do 41.10.7.** Linia 37 miała otwarte
  zgłoszenie bezpieczeństwa bez poprawki; wydanie 41.10.7 nie ma żadnej znanej
  podatności. Dla Operatora nic się nie zmienia w obsłudze — to ta sama
  przeglądarka na nowszym Chromium.

- **Kłódka rozpoznaje treść mieszaną** — strona po https, która dociąga skrypt
  albo obrazek po http, nie pokazuje się już jako bezpieczna. Panel kłódki
  wymienia hosty tych zasobów z nazwy.
- **Materiał mTLS nie jedzie w instalatorze.** Wcześniejsze pakiety niosły klucz
  prywatny klienta; stacje korzystające z kanału `wss://` wskazują go teraz
  zmiennymi `LYNX_RDZEN_TLS_CA`, `LYNX_RDZEN_TLS_CERT`, `LYNX_RDZEN_TLS_KLUCZ`
  albo ustawieniami `rdzenTlsCa`, `rdzenTlsCert`, `rdzenTlsKlucz`. Stacje
  pracujące po `ws://` w tunelu WireGuard nie wymagają żadnego działania.
- **Strona startowa i panel AI podpowiadają, od czego zacząć** na świeżym
  profilu; pasek zakładek bez zakładek nie zajmuje już wiersza.
- **Konto z wyczerpanym limitem jest oznaczone od razu** po uruchomieniu —
  wcześniej panel pokazywał je jako gotowe do czasu zmarnowania polecenia.
- **Kontrast całego interfejsu na progu WCAG AA** w obu motywach — powłoki
  i wszystkich 20 stron wewnętrznych; przełącznik kont opisany dla czytnika
  ekranu.
- **Polskie znaki w tekście interfejsu.** Część etykiet, komunikatów
  i podpowiedzi była pisana bez ogonków.
- **Kłódka pokazuje stan połączenia.** Wcześniej we wszystkich stanach
  wyświetlała znak zapytania — sam stan był wyliczany prawidłowo, błędna była
  tylko warstwa znaku. Rozpoznaje też treść mieszaną: strona po HTTPS
  wczytująca skrypty po HTTP nie wygląda już na bezpieczną, nawet jeśli host
  ma ręczny wyjątek certyfikatu.
- **Przełącznik kont panelu AI z klawiatury** — strzałki przechodzą między
  torami, **Home** i **End** skaczą na skraj, a **Tab** nie przechodzi już
  przez wszystkie cztery zakładki po drodze do wątku.

## Wymóg: tunel WireGuard

Moduł **Danaco AI** łączy się z rdzeniem `ws://10.66.0.1:8791` przez sieć
WireGuard do serwera danaco-system. Bez tunelu przeglądarka działa normalnie,
a panel czytelnie raportuje `offline` i ponawia próby.

Konfiguracja peera stacji roboczej jest opisana w instrukcji wydania 0.1.0
(`INSTALACJA.md` przy pakietach `20260730`) — procedura się nie zmieniła.

## Materiał mTLS dla kanału wss://

Pakiety instalacyjne nie zawierają materiału mTLS: katalog `tls/` nie jest
wnoszony do AppImage, pakietu deb ani instalatora Windows, a klucz prywatny
klienta nie trafia na stację razem z programem. Stacja, która łączy się z rdzeniem
Danaco AI kanałem `wss://`, wskazuje urząd certyfikacji, certyfikat i klucz klienta
zmiennymi środowiskowymi `LYNX_RDZEN_TLS_CA`, `LYNX_RDZEN_TLS_CERT`
i `LYNX_RDZEN_TLS_KLUCZ` albo ustawieniami `rdzenTlsCa`, `rdzenTlsCert`
i `rdzenTlsKlucz`. Zmienna ma pierwszeństwo przed ustawieniem. Stacja
pracująca po `ws://` w tunelu WireGuard nie wymaga żadnego działania.

## Token dostępu

**Nic nie trzeba wpisywać.** Wydanie wewnętrzne niesie token klienta
`operator-lynx` (decyzja Operatora o instalacji bezobsługowej, jak przy wydaniu
`20260730b`). Od wydania `20260917e` token nie jest stałą w kodzie: leży
w pliku `konfiguracja-wydania/token`, wstrzykiwanym przy budowie pakietu, więc
nie ma go w repozytorium. Kolejność źródeł po stronie programu: pole
w `lynx://ustawienia` → Danaco AI, zmienna `LYNX_AI_TOKEN`, plik
`ai-token` w katalogu profilu, plik wydania. Wymiana tokenu na stacji: wpisz
nowy w `lynx://ustawienia` albo połóż plik `ai-token` w katalogu profilu.

## Pierwsze uruchomienie

Po starcie panel Danaco AI (skrót **Ctrl+E**) powinien pokazać `ONLINE` i cztery
zakładki kont: **Core**, **Group**, **E-Admin**, **Com.pl**. Kropka przy nazwie
mówi o stanie: zielona — gotowy, bursztynowa — pracuje, czerwona — konto
niezalogowane albo z wyczerpanym limitem.

Pełen wykaz skrótów i gestów: **`lynx://skroty`**. Wersje składników i katalog
profilu: **`lynx://informacje`**.

## Przeniesienie pracy ze starej stacji

`lynx://ustawienia` → Dane przeglądania → **Zapisz dane do pliku**, a na nowej
stacji **Wczytaj dane z pliku**. Plik przenosi zakładki, notatki, listę do
przeczytania, przestrzenie robocze, grupy kart i ustawienia wyglądu.
**Nie przenosi haseł** — szyfruje je klucz systemowy konkretnego komputera.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
