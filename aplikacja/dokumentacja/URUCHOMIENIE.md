# Danaco Lynx — budowanie i uruchamianie

## Wymagania
* Node.js ≥ 22 (LTS) i npm,
* dostęp do rejestru npm (pobranie binarki Electrona ~110 MB),
* stacja robocza z GUI (Windows 10/11 lub Linux z X11/Wayland).
  Serwer danaco-system jest headless i **służy wyłącznie do budowania** —
  binarka Electrona wymaga bibliotek GTK, których tam nie ma.

## Uruchomienie deweloperskie (stacja robocza)

```bash
# 1. Pobierz katalog projektu (np. z serwera danaco-system)
#    scp -r danaco-system:/opt/danaco/lynx ./lynx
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
| Skrót | Działanie |
|---|---|
| Ctrl+T | nowa karta |
| Ctrl+W | zamknij kartę |
| Ctrl+R | odśwież stronę |
| **Ctrl+E** | panel E-Administratora |
| Ctrl+D | dodaj/usuń zakładkę bieżącej strony |
| Ctrl+H | historia przeglądania (lynx://historia) |
| Ctrl+J | pobierania (lynx://pobierania) |
| Ctrl+Shift+O | zakładki (lynx://zakladki) |
| Ctrl+, | ustawienia (lynx://ustawienia) |

## Budowanie pakietów instalacyjnych

Konfiguracja electron-buildera jest w `app/package.json` (sekcja `build`);
wyjście trafia do `/opt/danaco/lynx/_backups/dist/`.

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

Pliki: `ustawienia.json` (Hub, wyszukiwarka, motyw, prywatność),
`wyjatki-certyfikatow.json` (świadome wyjątki TLS per host),
`historia.json` (historia przeglądania), `zakladki.json` (zakładki),
`pobierania.json` (zakończone pobrania).

## Znane ograniczenia środowiska budowania (danaco-system)
* `xvfb-run electron .` nie działa: brak `libgtk-3.so.0` (i zapewne dalszych
  bibliotek GUI); bez sudo nie można ich doinstalować — test uruchomieniowy
  wykonuj na stacji roboczej;
* wykonano: `node --check` wszystkich plików JS (OK) oraz testy logiki modułów
  `ustawienia.js`, `certyfikaty.js`, `historia.js`, `zakladki.js` i
  `pobierania.js` (z zaślepką `electron`) pod czystym Node;
* test uruchomieniowy GUI (pasek zakładek, gwiazdka, strony `lynx://*`, realne
  pobieranie pliku) wymaga stacji roboczej z GUI — patrz uwaga o xvfb powyżej.
