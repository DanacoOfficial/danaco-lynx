# Danaco Lynx — architektura

Firmowa przeglądarka Grupy Danaco: powłoka na silniku Chromium poprzez
**Electron 37.x** (najnowsza stabilna linia 3x w chwili budowy: 37.10.3).

## Diagram modułów

```
┌────────────────────────────── PROCES GŁÓWNY (Node) ──────────────────────────────┐
│                                                                                  │
│  main.js ─ cykl życia, BaseWindow, układ widoków, menu (Ctrl+E/T/W/R/H/J/D), IPC │
│    ├── karty.js        menedżer kart: 1 karta = 1 WebContentsView                │
│    ├── protokol.js     schemat lynx:// (biała lista stron wewnętrznych)          │
│    ├── certyfikaty.js  'certificate-error' → blokada + wyjątki per host          │
│    ├── rozszerzenia.js menedżer wtyczek Chrome MV3 (load/enable/remove, stan)    │
│    ├── hasla.js        menedżer haseł: safeStorage (klucz systemowy), CRUD, gen. │
│    ├── ustawienia.js   magazyn JSON w userData (Hub, wyszukiwarka, motyw...)     │
│    ├── historia.js     zapis odwiedzin (userData/historia.json)                  │
│    ├── zakladki.js     zakładki (userData/zakladki.json)                         │
│    └── pobierania.js   przechwytywanie 'will-download' + postęp/pauza/anuluj     │
│                                                                                  │
│  preload.js        most contextBridge dla powłoki UI (window.lynx)               │
│  preload-karta.js  most lynx:// (window.lynxWewnetrzne) + agent haseł na WWW     │
└──────────────────────────────────────┬───────────────────────────────────────────┘
                                       │ IPC (invoke / send)
┌──────────────────────────────────────┴───────────────────────────────────────────┐
│                              RENDERERY (Chromium)                                │
│                                                                                  │
│  Widok powłoki UI (ui/index.html) — pokrywa całe okno                            │
│    ├── ui/interfejs.js        pasek kart, omnibox, kłódka, panel E-Admin         │
│    ├── ui/styl.css            ciemny motyw, akcent granatowo-złoty Danaco        │
│    └── ui/eadmin/lacznik.js   łącznik HTTP z Danaco Hub (transport+kolejka)      │
│                                                                                  │
│  Widoki kart (WebContentsView, po jednym na kartę) — leżą NAD widokiem UI,       │
│  wycięte tak, by pasek (88 px u góry) i panel E-Admin (380 px z prawej,          │
│  gdy otwarty) pozostały widoczne                                                 │
│                                                                                  │
│  Strony wewnętrzne (ui/strony/, biała lista w protokol.js):                      │
│    lynx://start  lynx://historia  lynx://zakladki  lynx://pobierania             │
│    lynx://certyfikaty  lynx://ustawienia  lynx://ostrzezenie-cert                │
│    lynx://rozszerzenia (menedżer wtyczek)  lynx://hasla (menedżer haseł)         │
└──────────────────────────────────────────────────────────────────────────────────┘
                                       │ HTTPS (fetch)
                          Danaco Hub (https://hub.danaco-core.pl)
```

## Kluczowe decyzje

### Karty przez WebContentsView (nie `<webview>`)
Tag `<webview>` jest oficjalnie odradzany przez zespół Electrona (niestabilne
API, gorsza wydajność i izolacja). Każda karta to osobny `WebContentsView`
dodawany do `BaseWindow.contentView`; menedżer (`karty.js`) steruje widocznością
(`setVisible`) i geometrią (`setBounds`). Powłoka UI to również
`WebContentsView` pokrywający całe okno — widok aktywnej karty leży nad nią
w obszarze treści, dzięki czemu pasek i panel nie wymagają osobnych okien.

### Omnibox
Interpretacja tekstu w `karty.js:_zinterpretuj()`:
`lynx://` (tylko biała lista) → strona wewnętrzna; `http(s)://` → URL wprost;
tekst wyglądający jak domena → `https://` + tekst; pozostałe → wyszukiwarka
(konfigurowalna, domyślnie DuckDuckGo). Schematy `file:`, `data:`,
`javascript:` są odrzucane.

### Wskaźnik kłódki
Stan wyprowadzany z API Electrona: zdarzenia nawigacji `webContents`
(`did-navigate`) + globalne zdarzenie `app.on('certificate-error')`.
Stany: `bezpieczna` (https, certyfikat prawidłowy), `ostrzezenie` (https
z ręcznym wyjątkiem certyfikatu), `niebezpieczna` (http), `lokalna` (lynx://).
Uwaga: to szkielet — docelowo warto dołożyć analizę mixed content
(`did-frame-navigate` + `securityState` z debuggera CDP).

### Panel E-Administratora
Panel jest częścią widoku powłoki UI (prawa strona, 380 px, Ctrl+E poprzez
akcelerator menu aplikacji — działa niezależnie od tego, który widok ma fokus).
Przełączenie panelu zwęża obszar widoków kart (main.js:`rozmiesc()`).

`ui/eadmin/lacznik.js` — warstwa łączności z Danaco Hub:
* transport: `fetch` z limitem czasu 6 s (`AbortController`),
* kontrakt: `GET {hubUrl}{hubEndpointStatus}` (sonda dostępności co 15 s),
  `POST {hubUrl}{hubEndpointCzat}` z ciałem `{autor, tresc, czas}`;
  odpowiedź może zawierać `{odpowiedz: "..."}` wyświetlaną w czacie,
* kolejka FIFO: wiadomości wysłane w stanie `offline` czekają i są ponawiane
  po odzyskaniu łączności (z zachowaniem kolejności),
* stany: `laczenie` / `online` / `offline`, sygnalizowane w nagłówku panelu
  i komunikatami systemowymi w historii czatu.

Adres Hub i endpoint są konfigurowalne w panelu (sekcja „Ustawienia połączenia")
i utrwalane w `userData/ustawienia.json`. Domyślnie
`https://hub.danaco-core.pl` + `/api/e-admin/czat`.
Kontrakt HTTP wymaga potwierdzenia z zespołem Danaco Hub (obecnie serwer
nie istnieje — panel poprawnie raportuje stan „offline" i kolejkuje).

### Rozszerzenia Chrome (`rozszerzenia.js` + `lynx://rozszerzenia`)
Pełny menedżer wtyczek Manifest V3. **Tor podstawowy to natywny
`session.extensions.loadExtension()`** (Electron ≥ 35; ze zgodnością wsteczną
`session.loadExtension`) — bezlicencyjny i wystarczający dla service workerów,
content scripts, `chrome.storage`, `declarativeNetRequest`.

**Decyzja licencyjna `electron-chrome-extensions`:** pakiet (v4.9.0) od v4 wymaga
klucza licencyjnego dla użytku komercyjnego. Próbujemy go uruchomić opcjonalnie
(klucz z `process.env.LYNX_ECE_LICENSE`), ale bez ważnej licencji konstruktor
rzuca wyjątkiem — łapiemy go i **pozostajemy przy torze natywnym** (stan warstwy
widoczny w nagłówku strony menedżera). Dopóki umowa licencyjna nie zostanie
zawarta, świadomie działamy na natywnym `session.extensions`.

**Źródła i trwałość:**
* wtyczki **wbudowane (firmowe)** — podkatalogi `app/rozszerzenia/<nazwa>/`
  (ładowane przy starcie; można je wyłączyć, ale nie usunąć z dysku);
* wtyczki **użytkownika** — dogrywane przyciskiem „Załaduj rozpakowane" (dialog
  wyboru katalogu, **wymaga GUI**); katalog jest **kopiowany** do profilu
  `userData/rozszerzenia/<slug>/`, więc żyje niezależnie od lokalizacji źródłowej;
* **stan włączenia** utrwalany w `userData/rozszerzenia.json` (przetrwuje
  restart — potwierdzone testem `test/rozszerzenia.test.js`).

**Menedżer `lynx://rozszerzenia`** (dane przez `window.lynxWewnetrzne`):
lista zainstalowanych, przełącznik włącz/wyłącz (ładuje/odładowuje z sesji na
żywo, bez restartu), usuń, „Załaduj rozpakowane", rozwijane szczegóły uprawnień
(`permissions` + `host_permissions` + `optional_permissions`), odznaki MV2/MV3
i „firmowe", sygnalizacja błędów ładowania.

**Ograniczenia MV3 i brak Chrome Web Store:**
* brak Chrome Web Store — instalacja wyłącznie przez rozpakowanie: plik `.crx`
  to ZIP z dodatkowym nagłówkiem; wystarczy zmienić rozszerzenie na `.zip`
  i rozpakować (lub `unzip nazwa.crx`), a katalog wskazać w menedżerze;
* Manifest V3: wspierany częściowo — działają service workery, content scripts,
  `chrome.storage`, `declarativeNetRequest` (od Electrona 37 w dużej mierze);
  NIE są zaimplementowane m.in. `chrome.identity`, `chrome.gcm`, sync,
  enterprise policies; MV2 jest ładowany, ale bez gwarancji pełnej zgodności;
* nowo dograne/usunięte wtyczki działają od razu (load/unload w bieżącej sesji);
  pełne przeładowanie service workera wtyczki bywa pewniejsze po restarcie.

### Menedżer haseł (`hasla.js` + `lynx://hasla`)
Bezpieczne przechowywanie danych logowania z integracją z formularzami WWW.

**Bezpieczeństwo przechowywania:**
* każde hasło jest szyfrowane Electronowym **`safeStorage.encryptString()`**
  (klucz systemowy: **DPAPI** na Windows, **Keychain** na macOS,
  **Secret Service/libsecret** lub **KWallet** na Linux) i zapisywane jako base64
  zaszyfrowanego bufora w `userData/hasla.json` (plik z uprawnieniami `0600`);
* **nigdy nie zapisujemy plaintextu**: jeśli `isEncryptionAvailable()===false`,
  moduł **odmawia zapisu** (zwraca błąd); odszyfrowanie następuje wyłącznie na
  żądanie (podgląd w menedżerze lub autouzupełnienie);
* login trzymany jest czytelnie (to nie sekret) — na potrzeby listy i podpowiedzi;
* backend **`basic_text`** (Linux bez keyringa) to jedynie **obfuskacja, nie
  pełne szyfrowanie** — menedżer wyświetla wtedy wyraźne ostrzeżenie
  (`getSelectedStorageBackend()`), tak samo jak przy całkowitym braku szyfrowania.

**Funkcje** (`lynx://hasla`, dane przez `window.lynxWewnetrzne`): zapisz/aktualizuj
(deduplikacja po domenie+loginie), lista, podgląd/edycja, usuń, **generator silnych
haseł** (CSPRNG `crypto.randomInt`, gwarancja po ≥1 znaku z każdej wybranej klasy,
tasowanie Fisher-Yates, konfigurowalna długość i klasy znaków), wskaźnik siły.

**Integracja z formularzami logowania (agent w `preload-karta.js`):**
* agent działa **wyłącznie w izolowanym świecie preloadu** na stronach http/https
  i **nie eksponuje żadnego API do świata strony** (brak `contextBridge` w tej
  gałęzi) — skrypty strony nie widzą `ipcRenderer` ani metod agenta;
* **domena jest zawsze wyprowadzana z rzeczywistego URL ramki**
  (`event.sender.getURL()` w procesie głównym), nie z danych przekazanych przez
  stronę — ochrona przed podszywaniem/phishingiem;
* autouzupełnienie i propozycja zapisu wymagają **świadomej akcji użytkownika**
  (baner „wypełnić?"/„zapisać?" wstrzykiwany do DOM strony);
* **ostrzeżenie o innej domenie**: przy niezgodności domeny zapisanego wpisu
  z bieżącym adresem agent nie wypełnia automatycznie i pokazuje ostrzeżenie;
  autouzupełnianie działa tylko dla **dokładnie tej samej domeny** (po normalizacji).

Testy logiki bez GUI: `test/hasla.test.js` (szyfrowanie↔odszyfrowanie, brak
plaintextu w pliku, CRUD, dopasowanie domen, generator, odmowa zapisu bez
szyfrowania) oraz `test/rozszerzenia.test.js` (skanowanie, trwałość stanu,
kopiowanie „załaduj rozpakowane", usuwanie). Atrapy `electron` przez
`require.cache`. **End-to-end autouzupełnianie/zapis na realnych stronach WWW
oraz dialog „załaduj rozpakowane" wymagają stacji z GUI.**

### Certyfikaty (`certyfikaty.js`)
* Każdy `certificate-error` jest domyślnie **blokowany** (`callback(false)`),
  a karta jest przenoszona na stronę `lynx://ostrzezenie-cert` z opisem błędu,
  wystawcą i podmiotem certyfikatu.
* Użytkownik może świadomie dodać wyjątek **per host** (przycisk na stronie
  ostrzeżenia → IPC `cert:dodaj-wyjatek` przez `preload-karta.js`, dostępny
  wyłącznie dla stron lynx://). Wyjątki są utrwalane w
  `userData/wyjatki-certyfikatow.json` i skutkują kłódką w stanie `ostrzezenie`.

**Import własnych CA (np. wewnętrzne CA Danaco):** Electron/Chromium korzysta
z systemowego magazynu zaufania:
* **Windows:** zaimportować certyfikat CA do magazynu „Zaufane główne urzędy
  certyfikacji" (`certlm.msc` dla komputera lub `certmgr.msc` dla użytkownika,
  albo GPO w domenie) — Lynx zaufa mu automatycznie;
* **Linux:** skopiować CA w PEM do `/usr/local/share/ca-certificates/*.crt`
  i wykonać `sudo update-ca-certificates`; Chromium czyta też bazę NSS
  użytkownika: `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "Danaco CA"
  -i danaco-ca.pem` (pakiet `libnss3-tools`) — wariant bez uprawnień roota.

### Rdzeń przeglądarki: historia, zakładki, pobierania, strony wewnętrzne
Wszystkie dane rdzenia trzymamy w prostych plikach JSON w `userData` — świadomie
bez SQLite, aby uniknąć natywnych zależności (kompilacja per platforma); wolumen
danych firmowej przeglądarki jest umiarkowany, a pliki są przenośne i łatwe do
audytu.

* **`historia.js`** (`userData/historia.json`) — zapisuje odwiedziny stron
  http(s) (adresy `lynx://` i puste są pomijane). Kolejne wejście na ten sam,
  ostatnio odwiedzony URL tylko odświeża znacznik czasu/tytuł (deduplikacja);
  górny limit 5000 wpisów (najstarsze odcinane). Zapis rejestrowany jest w
  `karty.js` na zdarzeniach `did-navigate` / `page-title-updated` i można go
  wyłączyć ustawieniem `historiaWlaczona` (prywatność). Strona `lynx://historia`
  daje wyszukiwanie, grupowanie po dniach, usuwanie pojedynczych wpisów i
  czyszczenie całości. Skrót **Ctrl+H**.

* **`zakladki.js`** (`userData/zakladki.json`) — dodawanie/usuwanie/przełączanie
  (bez duplikatów URL). Gwiazdka w pasku adresu i skrót **Ctrl+D** przełączają
  zakładkę dla aktywnej karty (`main.js:przelaczZakladkeAktywnej`), stan gwiazdki
  jest częścią komunikatu `ui:karty`. Pasek zakładek w powłoce UI oraz strona
  `lynx://zakladki` (menedżer) odświeżają się na żywo przez rozgłaszany kanał
  `zakladki:zmiana`. Widoczność paska steruje ustawienie `paskaZakladek`
  (wpływa na wysokość paska górnego — patrz `main.js:wysokoscPaska`).

* **`pobierania.js`** (`userData/pobierania.json`) — podpina się do
  `session.defaultSession` na zdarzeniu `will-download`, śledzi każdy
  `DownloadItem` (postęp, pauza/wznów/anuluj) i utrwala pozycje zakończone.
  Trwające pobrania żyją tylko w bieżącej sesji (obiekt `DownloadItem` nie jest
  serializowalny). „Pokaż w folderze" korzysta z `shell.showItemInFolder`.
  Strona `lynx://pobierania` odświeża się na żywo (kanał `pobierania:zmiana`
  rozgłaszany do wszystkich renderujących).

* **Strony wewnętrzne** korzystają z rozszerzonego mostu `preload-karta.js`
  (`window.lynxWewnetrzne`), dostępnego WYŁĄCZNIE dla `location.protocol==='lynx:'`.
  Most udostępnia wąskie, jawne API (nawigacja, historia, zakładki, pobierania,
  certyfikaty, ustawienia) — strony z internetu nie dostają go w ogóle.
  `lynx://start` ma logo Danaco, pole wyszukiwania, zegar oraz kafle zakładek i
  najczęściej odwiedzanych (częstość liczona z historii). `lynx://certyfikaty`
  to menedżer wyjatków TLS (podgląd + usuwanie, `cert:usun-wyjatek`).
  `lynx://ustawienia` to UI modułu `ustawienia.js` (wyszukiwarka, adresy Danaco
  Hub, motyw, prywatność); po zapisie `main.js` przelicza układ i rozgłasza
  `ui:ustawienia-zmiana` (aktualizacja paska zakładek/motywu bez restartu).

### Bezpieczeństwo
* `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
  we **wszystkich** widokach (powłoka UI i karty); Node dostępny wyłącznie
  w preloadach, które eksponują wąskie API przez `contextBridge`;
* strony z internetu nie dostają żadnego API — `preload-karta.js` eksponuje
  most tylko gdy `location.protocol === 'lynx:'`;
* sanityzacja `lynx://`: biała lista stron w `protokol.js` (brak dostępu do
  dowolnych ścieżek), biała lista w omniboksie, sztywna CSP dla stron
  wewnętrznych i dla powłoki UI;
* `setWindowOpenHandler` globalnie: `window.open` → nowa karta (tylko
  http/https), nigdy nowe okno;
* wyjątki certyfikatów: host walidowany wyrażeniem `^[a-z0-9.-]+$`.

## Struktura katalogów

```
/opt/danaco/lynx/
├── app/                      kod aplikacji (pakiet npm danaco-lynx)
│   ├── package.json          skrypty: start, pack (AppImage + NSIS)
│   ├── main.js               proces główny
│   ├── karty.js  protokol.js  certyfikaty.js  rozszerzenia.js  ustawienia.js
│   ├── historia.js  zakladki.js  pobierania.js   rdzeń przeglądarki (JSON)
│   ├── preload.js  preload-karta.js
│   ├── ui/                   powłoka: index.html, styl.css, interfejs.js
│   │   ├── eadmin/lacznik.js łącznik Danaco Hub
│   │   └── strony/           start, historia, zakladki, pobierania,
│   │                         certyfikaty, ustawienia, ostrzezenie-cert (lynx://)
│   └── rozszerzenia/         rozpakowane rozszerzenia Chrome (CZYTAJ.txt)
├── dokumentacja/             ten katalog
└── _backups/                 kopie oraz wyjście electron-buildera (dist/)
```

## Zrealizowany rdzeń (Operator: „najpierw rdzeń")
* historia przeglądania (`historia.js`, `lynx://historia`, Ctrl+H),
* zakładki: gwiazdka + Ctrl+D, pasek zakładek, menedżer (`lynx://zakladki`),
* menedżer pobierań (`pobierania.js`, `lynx://pobierania`, will-download),
* dopracowana strona startowa `lynx://start` (logo, wyszukiwarka, zegar, kafle),
* menedżer wyjątków certyfikatów (`lynx://certyfikaty`),
* ustawienia (`lynx://ustawienia`): wyszukiwarka, Danaco Hub, motyw, prywatność.

## Co dalej (świadomie poza rdzeniem)
* prawdziwa detekcja mixed content i szczegóły certyfikatu po kliknięciu kłódki,
* trwała historia czatu E-Administratora (obecnie tylko w pamięci sesji),
* uwierzytelnianie do Danaco Hub (token/mTLS) po ustaleniu kontraktu,
* UI listy zainstalowanych rozszerzeń Chrome,
* wznawianie przerwanych pobrań po restarcie (obecnie oznaczane jako błąd),
* motyw jasny (obecnie tylko ciemny; klucz `motyw` już istnieje),
* klucz licencyjny `electron-chrome-extensions` lub decyzja o pozostaniu przy
  natywnym `session.extensions`.
