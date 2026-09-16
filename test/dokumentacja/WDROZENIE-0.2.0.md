---
name: danaco-lynx-wdrozenie-020
description: >-
  Protokół wdrożenia przeglądarki Danaco Lynx 0.2.0 i rdzenia modułu AI
  danaco-lynx-ai: co zrobiono, co zostało do wykonania z uprawnieniami roota,
  kolejność przepięcia, kontrola i punkt powrotu.
product: Danaco Core CRS
version: v0.2.0
date: 04.09.2026
mark: Danaco Core CRS
---

# Wdrożenie Danaco Lynx 0.2.0

## 1. Stan na 04.09.2026

**Wykonane i zweryfikowane na danaco-system:**

| Element | Gdzie | Stan |
|---|---|---|
| Kod przeglądarki 0.2.0 | `/opt/danaco/lynx-test/app` | kompletny, uruchomiony pod Xvfb |
| Rdzeń modułu AI | `/opt/danaco/lynx-ai` | działa na porcie 8791, cztery konta zalogowane |
| Klient `operator-lynx` | `/opt/danaco/lynx-ai/konfiguracja/klienci.json` | zarejestrowany, rola `operator` |
| Prompt systemowy | `/opt/danaco/lynx-ai/konfiguracja/system-lynx.md` | wgrany, tory ruszają z rolą asystenta |
| Testy modułów | `app/test/rdzen.test.js` | 41/41 |
| Smoke-test rdzenia AI | `lynx-ai/smoke_test.py` | 13/13 |
| Przegląd funkcji w działającej przeglądarce | `app/test/przeglad-powloki.py` | 38/38 |
| Przegląd stron wewnętrznych | `app/test/przeglad-stron.py` | 17/17 |

**Produkcja `/opt/danaco/lynx` pozostaje nietknięta.** Przebudowa leży obok,
w `/opt/danaco/lynx-test`, i to jest punkt powrotu: dopóki nie przepniemy
katalogu, Operator ma dotychczasowe wydanie.

## 2. Do wykonania z uprawnieniami roota

Sesja pracuje w trybie, w którym `sudo install`, `sudo systemctl` i tworzenie
dowiązań w `/etc` są odrzucane. Poniższe polecenia wykonuje Operator albo
e-Administrator.

### 2.1. Usługa rdzenia AI jako jednostka systemd

Dziś rdzeń działa jako proces uruchomiony ręcznie — **nie przetrwa restartu
serwera**. Instalacja jednostki:

```bash
sudo install -m 0644 /opt/danaco/lynx-ai/danaco-lynx-ai.service \
    /etc/systemd/system/danaco-lynx-ai.service
sudo systemctl daemon-reload
sudo systemctl enable --now danaco-lynx-ai
systemctl status danaco-lynx-ai --no-pager
```

Przed uruchomieniem jednostki trzeba zatrzymać proces ręczny, żeby nie zajmował
portu:

```bash
PID=$(ss -ltnp | grep 127.0.0.1:8791 | grep -oP 'pid=\K[0-9]+' | head -1)
[ -n "$PID" ] && kill "$PID"
```

### 2.2. Przepięcie przeglądarki na wydanie 0.2.0

```bash
# 1. Kopia stanu bieżącego (punkt powrotu)
sudo cp -a /opt/danaco/lynx /opt/danaco/lynx.przed-0.2.0

# 2. Podmiana drzewa aplikacji i dokumentacji
sudo rsync -a --delete \
    --exclude node_modules --exclude dist \
    /opt/danaco/lynx-test/app/ /opt/danaco/lynx/app/
sudo rsync -a /opt/danaco/lynx-test/dokumentacja/ /opt/danaco/lynx/dokumentacja/
sudo chown -R ubuntu:ubuntu /opt/danaco/lynx/app /opt/danaco/lynx/dokumentacja
```

`node_modules` i `tls/` zostają z dotychczasowej instalacji — zależności się nie
zmieniły, materiał mTLS też nie.

### 2.3. Pakiety na stronę pobrań

**Pakiety są już zbudowane i sprawdzone** — leżą w `/opt/danaco/lynx-test/wydania`
razem z `SHA256SUMS-20260904k.txt`:

| Plik | Rozmiar |
|---|---|
| `Danaco-Lynx-0.2.0-linux-x64-20260904k.AppImage` | 116 MB |
| `Danaco-Lynx-0.2.0-win-x64-setup-20260904k.exe` | 92 MB |
| `danaco-lynx_0.2.0_amd64_20260904k.deb` | 91 MB |

AppImage uruchomiono kontrolnie pod Xvfb: powłoka wstaje, panel łączy się
z rdzeniem AI (`online`, cztery tory), strona `lynx://pobierania` się otwiera. Na serwerze AppImage
wymaga `--appimage-extract-and-run` jako **pierwszej** flagi (brak FUSE);
u Operatora, z FUSE, wystarczy dwuklik.

**Przed publikacją sprawdź, czy pakiety są nowsze niż kod.** Każda poprawka
w `app/` unieważnia pakiety; przebudowa to `./node_modules/.bin/electron-builder
--linux AppImage deb --win nsis`, po niej przeliczenie `SHA256SUMS`:

```bash
cd /opt/danaco/lynx-test/app
find . -newer dist -name '*.js' -not -path './node_modules/*' | head   # pusto = pakiety aktualne
```

Publikacja na `hub.danaco-core.pl/wydania/` przebiega jak przy wydaniu
`20260730b`: skopiowanie plików, podmiana odsyłaczy, usunięcie ze strony
pakietów `20260730b` (w katalogu `wydania/` zostają).

**Token rdzenia AI jest wbudowany w pakiet** (`aiToken` w `ustawienia.js`),
zgodnie z decyzją Operatora o instalacji bezobsługowej z wydania `20260730b`.
Klient `operator-lynx` jest już zarejestrowany po stronie rdzenia.

## 3. Kolejność

1. Jednostka systemd rdzenia AI (§ 2.1) — **najpierw**, żeby po przepięciu
   przeglądarki panel od razu miał z czym rozmawiać.
2. Kontrola rdzenia: `cd /opt/danaco/lynx-ai && ./smoke_test.py` → 13/13.
3. Przepięcie przeglądarki (§ 2.2).
4. Kontrola po przepięciu (§ 4).
5. Pakiety i strona pobrań (§ 2.3) — dopiero po przejściu kontroli.

Nie odwracać kolejności 1 i 3.

## 4. Kontrola po przepięciu

```bash
cd /opt/danaco/lynx/app
npm test                                   # 36 + hasła + rozszerzenia
ss -ltn | grep 8791                        # rdzeń AI nasłuchuje

# uruchomienie kontrolne bez GUI
Xvfb :77 -screen 0 1600x1000x24 &
DISPLAY=:77 ./node_modules/.bin/electron . --no-sandbox --disable-gpu \
    --remote-debugging-port=9222 &
sleep 15
python3 test/przeglad-powloki.py           # 38 sprawdzeń
DISPLAY=:77 import -window root /tmp/lynx-po-wdrozeniu.png
```

Przegląd musi dać **38 zaliczonych, 0 błędów**, a `test/przeglad-stron.py` **17/17**. Zrzut ekranu jest częścią
protokołu — bez niego krok interfejsu nie jest zamknięty.

## 5. Czego wdrożenie nie zamyka

- **Konto `group` ma wyczerpany limit tygodniowy** (reset 5.09, 6:00 UTC).
  To stan konta, nie usterka. Tor jest oznaczony w panelu, pozostałe trzy pracują.
- **Historia rozmów AI żyje w pamięci procesu rdzenia** — restart usługi ją
  czyści. Sama sesja modelu przeżywa dzięki `--resume`.
- **Pakiety wymagają podpisu** dla wydania Windows tak samo jak dotąd; ta
  przebudowa niczego w tym nie zmienia.
- **`/opt/danaco/lynx-test`** zostaje do czasu potwierdzenia wdrożenia przez
  Operatora; potem można go usunąć razem z `/opt/danaco/lynx.przed-0.2.0`.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
