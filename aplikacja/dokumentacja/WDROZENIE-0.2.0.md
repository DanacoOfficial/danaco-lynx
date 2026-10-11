---
name: danaco-lynx-wdrozenie-020
description: >-
  Protokół wdrożenia przeglądarki Danaco Lynx 0.2.0 i rdzenia modułu AI
  danaco-lynx-ai: co zrobione na serwerze, co zostaje do wykonania na stacjach
  roboczych, kolejność, kontrola i punkt powrotu.
product: Danaco Core CRS
version: v0.2.0
date: 16.09.2026
mark: Danaco Core CRS
---

# Wdrożenie Danaco Lynx 0.2.0

## 1. Stan na 16.09.2026

**Wykonane i zweryfikowane na danaco-system:**

| Element | Gdzie | Stan |
|---|---|---|
| Kod przeglądarki 0.2.0 | `/danaco-server/danaco-projects/danaco-lynx/environments/production/app/aplikacja/app` | jedyne drzewo w repozytorium, uruchomione pod Xvfb |
| Rdzeń modułu AI | `/danaco-server/danaco-projects/danaco-lynx/environments/production/app/ai` | jednostka systemd włączona, port 8791 nasłuchuje |
| Klient `operator-lynx` | `ai/konfiguracja/klienci.json` | zarejestrowany, rola `operator` |
| Prompt systemowy | `ai/konfiguracja/system-lynx.md` | wgrany, tory ruszają z rolą asystenta |
| Testy nieinteraktywne | `npm test` | 82/82 |
| Smoke-test rdzenia AI | `ai/smoke_test.py` | 13/13 |
| Przegląd funkcji w działającej przeglądarce | `app/test/przeglad-powloki.py` | 51/51 |
| Przegląd stron wewnętrznych | `app/test/przeglad-stron.py` | 20/20 |

**Serwer jest już na 0.2.0.** Drzewo 0.1.0 i równoległa kopia robocza zostały
scalone; punktem powrotu nie jest dziś osobny katalog, lecz **historia git** —
wersja 0.1.0 leży w commicie bazowym repozytorium.

Pozostaje **wdrożenie na stacje robocze**: rozdanie pakietów z `wydania/`
i, na stacjach korzystających z kanału `wss://`, wskazanie materiału mTLS
(patrz § 2.2).

## 2. Do wykonania z uprawnieniami roota

### 2.1. Usługa rdzenia AI jako jednostka systemd — WYKONANE

Jednostka jest zainstalowana i włączona; rdzeń wstaje po restarcie serwera.
Kontrola stanu:

```bash
systemctl is-active danaco-lynx-ai
systemctl is-enabled danaco-lynx-ai
ss -ltn | grep 8791
```

Polecenia instalacyjne zostawione na wypadek odtwarzania serwera od zera:

```bash
sudo install -m 0644 /danaco-server/danaco-projects/danaco-lynx/environments/production/app/ai/danaco-lynx-ai.service \
    /etc/systemd/system/danaco-lynx-ai.service
sudo systemctl daemon-reload
sudo systemctl enable --now danaco-lynx-ai
systemctl status danaco-lynx-ai --no-pager
```

Gdyby port zajmował proces uruchomiony ręcznie, trzeba go najpierw zatrzymać:

```bash
PID=$(ss -ltnp | grep 127.0.0.1:8791 | grep -oP 'pid=\K[0-9]+' | head -1)
[ -n "$PID" ] && kill "$PID"
```

### 2.2. Materiał mTLS na stacjach roboczych

Przepięcie drzewa na serwerze jest wykonane — repozytorium prowadzi jedno
drzewo 0.2.0, a punktem powrotu jest historia git (§ 1). Do zrobienia zostaje
materiał kryptograficzny na stacjach.

**Materiał mTLS nie jedzie już w pakiecie.** Katalog `tls/` był wnoszony do
AppImage i do instalatora NSIS przez `extraResources`, więc klucz prywatny
klienta trafiał na każdą stację z prawami `0644`. Od tego wydania instalator go
nie niesie; na stacjach, które korzystają z kanału `wss://`, materiał wskazuje
się zmiennymi `LYNX_RDZEN_TLS_CA`, `LYNX_RDZEN_TLS_CERT`, `LYNX_RDZEN_TLS_KLUCZ`
albo ustawieniami `rdzenTlsCa`, `rdzenTlsCert`, `rdzenTlsKlucz`. Stacje pracujące
po `ws://` na łączu WireGuard nie wymagają żadnego działania.

### 2.3. Pakiety na stronę pobrań

**Nowsze pakiety `20260917t`** (AppImage, deb, instalator Windows) są zbudowane
i sprawdzone na *zbudowanym* pakiecie jednym poleceniem `app/test/sprawdz-pakiet.sh`
— przegląd narzędzi 99/0, przeglądy funkcji (uchwyt podziału, spis nawigacji,
menu sieci i zakładek, kafle i skrzynka pulpitu), przegląd stron 23/23, audyt
konsoli bez uwag. Leżą w
`/danaco-server/danaco-projects/danaco-lynx/environments/production/app/aplikacja/wydania` razem z `SHA256SUMS-20260917t.txt`,
ale **nie są jeszcze opublikowane** na `hub.danaco-core.pl/wydania/` — publikacja
czeka na decyzję Operatora. Niosą konta z personalizacją, pulpit z integracjami,
menu podręczne z zapisem strony, rozszerzenia z przyciskiem akcji i instalacją
z archiwum, subskrypcję listy tarczy, token rdzenia AI wyjęty z kodu, a od
`20260917f` także uchwyt proporcji widoku dzielonego, spis nawigacji pod prawym
przyciskiem strzałek, menu podręczne podglądu sieci i paska zakładek, własne
kafle dodawane wprost z pulpitu, wejście w wiadomość ze skrzynki i prognozę
godzinową w kaflu pogody. Wydanie `20260917g` dołożyło kalendarz na pulpicie,
zgłoszenie końca pobierania, przenosiny profilu razem z kontami i ich
personalizacją, próg usypiania kart do wyboru oraz kopiowanie strony jako
odsyłacza `[tytuł](adres)`. Wydanie `20260917h` dołożyło zwijanie grup kart,
przeciąganie zakładek na pasku i własnych kafli pulpitu, szukanie
w ustawieniach, sekcję „Ostatnio zamknięte" na stronie startowej, podpowiedzi
omniboksu z notatek i listy do przeczytania oraz naprawę osieroconej grupy,
która potrafiła zapętlić przerysowanie paska kart. Wydanie `20260917i` dokłada
zapis historii do arkusza CSV, zapis rozmowy Danaco AI jako notatki, powrót do
100% kliknięciem w znacznik powiększenia oraz poprawiony kontrast etykiety
nieaktywnego toru AI. Wydanie `20260917j` dokłada zamykanie duplikatów kart
z menu podręcznego i palety poleceń oraz audyt dostępności powłoki w siedmiu
stanach w zestawie sprawdzeń pakietu.

Wydanie opublikowane dziś to nadal `20260916m` — leży w tym samym katalogu
razem z `SHA256SUMS-20260916m.txt` i jest widoczne na `hub.danaco-core.pl/wydania/`:

| Plik | Rozmiar |
|---|---|
| `Danaco-Lynx-0.2.0-linux-x64-20260916m.AppImage` | 114 MB |
| `Danaco-Lynx-0.2.0-win-x64-setup-20260916m.exe` | 93 MB |
| `danaco-lynx_0.2.0_amd64_20260916m.deb` | 89 MB |

Wydanie `20260916m` stoi na Electronie 41.10.7 (Chrome/146.0.7680.216) i niesie
skrót powiększenia na `Ctrl+=`, wskazówki na ubogiej stronie startowej,
podpowiadające komunikaty pustych stron, kopiowanie odpowiedzi modelu oraz
otwieranie pobranego pliku i zrzutu wprost z listy oraz filtr na stronie skrótów. Poprzednie wydania z tego dnia zostały
usunięte z obu miejsc, żeby nie krążyły pakiety tej samej wersji na różnym kodzie.

AppImage uruchomiono kontrolnie pod Xvfb: powłoka wstaje, panel łączy się
z rdzeniem AI (`online`, cztery tory), strona `lynx://pobierania` się otwiera. Na serwerze AppImage
wymaga `--appimage-extract-and-run` jako **pierwszej** flagi (brak FUSE)
i `TMPDIR` wskazującego dysk (np. `/var/tmp/...`), bo rozpakowanie do `/tmp`
przepełnia tmpfs;
u Operatora, z FUSE, wystarczy dwuklik.

**Przed publikacją sprawdź, czy pakiety są nowsze niż kod.** Każda poprawka
w `app/` unieważnia pakiety; przebudowa to `./node_modules/.bin/electron-builder
--linux AppImage deb --win nsis`, po niej przeliczenie `SHA256SUMS`:

```bash
cd /danaco-server/danaco-projects/danaco-lynx/environments/production/app/aplikacja/app
find . -newer dist -name '*.js' -not -path './node_modules/*' | head   # pusto = pakiety aktualne
```

Publikacja na `hub.danaco-core.pl/wydania/` przebiega jak przy wydaniu
`20260730b`: skopiowanie plików, podmiana odsyłaczy, usunięcie ze strony
pakietów `20260730b` (w katalogu `wydania/` zostają).

**Token rdzenia AI jest wbudowany w pakiet** (`aiToken` w `ustawienia.js`),
zgodnie z decyzją Operatora o instalacji bezobsługowej z wydania `20260730b`.
Klient `operator-lynx` jest już zarejestrowany po stronie rdzenia.

## 3. Kolejność

Kroki 1-3 są **wykonane na serwerze**; zostają 4 i 5, dotyczące stacji.

1. ~~Jednostka systemd rdzenia AI (§ 2.1).~~ Wykonane.
2. ~~Kontrola rdzenia: `cd /danaco-server/danaco-projects/danaco-lynx/environments/production/app/ai && ./smoke_test.py` → 13/13.~~ Wykonane.
3. ~~Przepięcie drzewa przeglądarki.~~ Wykonane — jedno drzewo 0.2.0.
4. Materiał mTLS na stacjach korzystających z `wss://` (§ 2.2).
5. Pakiety i strona pobrań (§ 2.3) — dopiero po przejściu kontroli (§ 4).

Rdzeń AI musi stać, zanim stacje dostaną pakiety — inaczej panel na stacji
nie ma z czym rozmawiać.

## 4. Kontrola po przepięciu

```bash
cd /danaco-server/danaco-projects/danaco-lynx/environments/production/app/aplikacja/app
npm test                                   # 82 sprawdzenia
ss -ltn | grep 8791                        # rdzeń AI nasłuchuje

# uruchomienie kontrolne bez GUI
Xvfb :77 -screen 0 1600x1000x24 &
DISPLAY=:77 ./node_modules/.bin/electron . --no-sandbox --disable-gpu \
    --remote-debugging-port=9222 &
sleep 15
python3 test/przeglad-powloki.py           # 52 sprawdzenia
DISPLAY=:77 import -window root /tmp/lynx-po-wdrozeniu.png
```

Przegląd musi dać **52 zaliczone, 0 błędów**, a `test/przeglad-stron.py`
**20/20**. Dochodzą audyty: `test/audyt-dostepnosci-stron.py` (0 usterek)
oraz `test/audyt-kontrastu-stron.py` (0 węzłów poniżej progu); oba przyjmują
`LYNX_PORT`, więc da się je puścić na zbudowanym pakiecie. Zrzut ekranu jest częścią protokołu — bez niego krok interfejsu nie
jest zamknięty.

### 2.4. Pakiety 0.1.0 na stronie pobrań niosą klucz mTLS

Katalog `wydania-publiczne/` jest serwowany przez Caddy pod
`hub.danaco-core.pl/wydania/` (blok `handle_path /wydania/*`, dostęp za
`basic_auth`, konto `operator`). Leżały w nim **pakiety 0.1.0
z 30.07.2026**, zbudowane jeszcze z `extraResources` wnoszącym katalog `tls`
(stan sprzed 16.09.2026 — dziś leży tam wydanie `20260916m`).

Sprawdzone bez rozpakowywania całości — wykaz zawartości pakietu `deb`:

```bash
ar p danaco-lynx_0.1.0_amd64_20260730b.deb data.tar.xz | tar -tJ | grep tls
# ./opt/Danaco Lynx/resources/tls/klient-lynx.klucz
# ./opt/Danaco Lynx/resources/tls/klient-lynx.crt
# ./opt/Danaco Lynx/resources/tls/ca.crt
```

Klucz prywatny klienta był więc do pobrania przez sieć każdemu, kto zna hasło
konta `operator`.

**WYKONANE 16.09.2026.** Pakiety 0.1.0 zdjęte ze strony pobrań, w ich miejsce
kolejne wydania z tego dnia — obecnie `20260916m` — które katalogu `tls` nie zawierają (sprawdzone wykazem
zawartości `deb`: zero trafień na `resources/tls`). Katalog zachowuje
dotychczasowe prawa `0640` i pozostaje za `basic_auth`. Materiał WireGuard
i APK e-Administratora **nietknięte** — są tam celowo, jako droga
provisioningu stacji.

Źródła 0.1.0 zostają w commicie bazowym repozytorium, więc pakiet da się
odtworzyć, gdyby był potrzebny.

**Do wykonania przez Operatora: wymiana samego materiału mTLS.** Klucz był
rozdawany w instalatorze przez półtora miesiąca, więc należy go traktować jako
ujawniony niezależnie od tego, że pakiety już go nie niosą. Wymaga dostępu do
CA Danaco.

## 5. Czego wdrożenie nie zamyka

- **Wyczerpany limit konta to stan konta, nie usterka.** Tor jest wtedy
  oznaczony czerwoną kropką w panelu, a pozostałe trzy pracują dalej.
- **Dziennik biegów wymaga prawa zapisu** dla użytkownika usługi w katalogu
  `ai/dziennik`. Przy braku prawa rdzeń pracuje, ale każdy bieg zostawia
  w logu systemd wpis `[dziennik] zapis nieudany`.
- **Historia rozmów AI żyje w pamięci procesu rdzenia** — restart usługi ją
  czyści. Sama sesja modelu przeżywa dzięki `--resume`.
- **Pakiety wymagają podpisu** dla wydania Windows tak samo jak dotąd; ta
  przebudowa niczego w tym nie zmienia.
- **Punktem powrotu jest historia git**, nie kopia katalogu. Wersja 0.1.0 leży
  w commicie bazowym repozytorium i stamtąd się ją odtwarza.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
