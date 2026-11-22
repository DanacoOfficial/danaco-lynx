---
name: danaco-lynx-uruchomienie
description: >-
  Budowanie, uruchamianie i kontrola przeglądarki Danaco Lynx 0.2.0 wraz z rdzeniem
  modułu AI danaco-lynx-ai. Wymagania, skróty klawiszowe, testy, pakiety.
product: Danaco Core CRS
version: v0.2.0
date: 16.09.2026
mark: Danaco Core CRS
---
<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->

# Danaco Lynx — budowanie i uruchamianie

## Wymagania
* Node.js ≥ 22 (LTS) i npm,
* dostęp do rejestru npm (pobranie binarki Electrona ~110 MB),
* stacja robocza z GUI (Windows 10/11 lub Linux z X11/Wayland).
  Serwer danaco-system jest headless i **służy wyłącznie do budowania** —
  binarka Electrona wymaga bibliotek GTK, których tam nie ma.

## Uruchomienie deweloperskie (stacja robocza)

```bash
# 1. Pobierz katalog projektu (np. z serwera danaco-kvm-gra2)
#    scp -r danaco-kvm-gra2:/srv/projects/danaco-lynx/environments/production/app/aplikacja ./lynx
cd lynx/app

# 2. Zainstaluj zależności (pobiera Electrona)
npm install

# 3. Start
npm start
```

Windows (PowerShell): te same polecenia; npm dostarcza `electron.cmd`,
niczego więcej nie trzeba konfigurować.

Linux — jeżeli pojawi się błąd sandboksa Chromium
(`The SUID sandbox helper binary was found, but is not configured correctly`),
uruchom przez `npm start -- --no-sandbox` **tylko** na maszynach testowych,
docelowo zainstaluj aplikację z pakietu (AppImage konfiguruje sandbox sam).

## Skróty klawiszowe

Pełen wykaz jest w samej przeglądarce: **`lynx://skroty`**. Najczęstsze:

| Skrót | Działanie |
|---|---|
| **Ctrl+E** | panel Danaco AI |
| **Ctrl+K** | paleta poleceń |
| Ctrl+T / Ctrl+W | nowa karta / zamknij kartę |
| Ctrl+Shift+P | nowa karta prywatna |
| Ctrl+Shift+T | przywróć zamkniętą kartę |
| Ctrl+Shift+A | wyszukiwarka otwartych kart |
| Ctrl+F | znajdź na stronie |
| Ctrl+Alt+R | tryb czytnika |
| Ctrl+Alt+S | widok dzielony |
| Ctrl+Shift+S / Ctrl+P | zrzut strony / zapis do PDF |
| Ctrl+Shift+N | notatnik |
| Ctrl+H / Ctrl+J / Ctrl+Shift+O | historia / pobierania / zakładki |
| Ctrl+, | ustawienia |

## Moduł AI — rdzeń po stronie serwera

Panel Danaco AI nie działa bez usługi **`danaco-lynx-ai`** na danaco-kvm-gra2
(port 8791; od przeprowadzki 10.2026 nasłuch tylko 127.0.0.1 — dawny tunel WireGuard
10.66.0.1 do danaco-system nie istnieje, dostęp zdalny czeka na decyzję właściciela). Opis usługi, protokołu i konfiguracji:
`/srv/projects/danaco-lynx/environments/production/current/services/lynx/ai/CZYTAJ.md`.

```bash
# stan usługi
ss -ltn | grep 8791

# kontrola protokołu bez zużycia subskrypcji
cd /srv/projects/danaco-lynx/environments/production/current/services/lynx/ai && ./smoke_test.py

# wykaz kont widzianych przez rdzeń
python3 klient_test.py --port 8791 --token "$(cat konfiguracja/token)" --konta
```

Adres i token rdzenia AI ustawia się w przeglądarce w sekcji **Połączenie i konta**
na dole panelu albo w `lynx://ustawienia` → Danaco AI. Wydanie wewnętrzne ma
token wbudowany (instalacja bezobsługowa) — pole zostaje puste tylko wtedy, gdy
Operator sam je wyczyści.

Gdy panel pokazuje **offline**: usługa nie działa albo adres wskazuje `wss://`,
a rdzeń nasłuchuje po `ws://`. Kanał `wss://` z mTLS jest obsługiwany, ale
włącza go wyłącznie jawny wpis adresu — samo posiadanie materiału go nie włącza.

## Testy

```bash
cd app
npm test                 # rdzeń, hasła, rozszerzenia, pobierania, zakładki
npm run test:rdzen       # 41 sprawdzeń bez Electrona i bez GUI

# w działającej przeglądarce (--remote-debugging-port=9222):
python3 test/przeglad-powloki.py       # 48 sprawdzeń funkcji
python3 test/przeglad-stron.py         # 20 stron lynx://
python3 test/audyt-konsoli-stron.py    # konsola każdej strony
python3 test/audyt-pamieci.py          # procesy i RSS
```

## Budowanie pakietów instalacyjnych

Konfiguracja electron-buildera jest w `app/package.json` (sekcja `build`);
wyjście trafia do `app/dist/`.

```bash
cd app

# Linux AppImage + Windows NSIS (cele zdefiniowane w skrypcie):
npm run pack

# tylko jedna platforma:
npx electron-builder --linux AppImage
npx electron-builder --win nsis
```

Uwagi:
* instalator **Windows (NSIS)** buduje się natywnie na Windows; budowa
  Windows-na-Linuksie wymaga zainstalowanego Wine — na serwerze headless bez
  sudo zwykle niedostępne, dlatego pakiety Windows buduj na stacji Windows;
* AppImage buduje się na dowolnym Linuksie bez uprawnień roota;
* podpisywanie kodu (Windows Authenticode) nie jest skonfigurowane — do
  uzupełnienia certyfikatem firmowym przed dystrybucją.

## Konfiguracja po uruchomieniu
* **Danaco Hub:** panel E-Administratora (Ctrl+E) → „Ustawienia połączenia
  z Danaco Hub" → adres i endpoint; zapis w profilu użytkownika
  (`userData/ustawienia.json`). Dopóki Hub jest nieosiągalny, panel pokazuje
  stan „offline", a wiadomości czekają w kolejce.
* **Rozszerzenia:** rozpakowane rozszerzenia Chrome wgraj do
  `app/rozszerzenia/<nazwa>/` (musi istnieć `manifest.json`) i zrestartuj
  przeglądarkę — szczegóły i ograniczenia w `ARCHITEKTURA.md`.
* **Własne CA:** import do systemowego magazynu zaufania — instrukcje
  per system w `ARCHITEKTURA.md`, sekcja „Certyfikaty".

## Ścieżki profilu użytkownika (userData)
* Linux: `~/.config/danaco-lynx/`
* Windows: `%APPDATA%\danaco-lynx\`

Pliki: `ustawienia.json` (rdzeń AI, wyszukiwarka, motyw, prywatność, karty),
`wyjatki-certyfikatow.json` (świadome wyjątki TLS per host),
`historia.json`, `zakladki.json`, `pobierania.json`, `grupy.json`,
`przestrzenie.json` (przestrzenie robocze i sesja ostatniego zamknięcia),
`notatki.json` (notatki i lista do przeczytania), `zrzuty.json`,
`tarcza.json` (tarcza prywatności), `uprawnienia.json` (zgody per witryna),
`hasla.json` (szyfrowane kluczem systemowym) oraz katalog `zrzuty/`.

## Uruchomienie bez GUI (serwer danaco-system)

Wbrew wcześniejszemu zapisowi w tym dokumencie **przeglądarka uruchamia się na
danaco-system pod Xvfb** — biblioteki GUI są tam obecne. Sprawdzone 04.09.2026;
tą drogą wykonano zrzuty ekranu do weryfikacji wyglądu.

```bash
# ekran wirtualny
Xvfb :77 -screen 0 1600x1000x24 &

# uruchomienie (sandbox Chromium wymaga roota, więc na serwerze go wyłączamy)
cd /srv/projects/danaco-lynx/environments/production/current/apps/lynx/browser
DISPLAY=:77 ./node_modules/.bin/electron . --no-sandbox --disable-gpu

# zrzut ekranu
DISPLAY=:77 import -window root /tmp/lynx.png
```

Do sterowania interfejsem bez klawiatury służy port debugowania Chromium
(`--remote-debugging-port=9222`) i `Runtime.evaluate` — tak przetestowano panel
Danaco AI, narzędzia kontekstu strony i motyw jasny.

**Nadal obowiązuje:** `--no-sandbox` wyłącznie na maszynach testowych. U Operatora
aplikacja instaluje się z pakietu, który konfiguruje sandbox sam.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
