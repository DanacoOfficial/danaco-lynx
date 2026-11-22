---
name: danaco-lynx-architektura
description: >-
  Architektura przeglądarki Danaco Lynx po przebudowie 0.2.0: powłoka Electron,
  moduł Danaco AI na czterech kontach subskrypcyjnych, rdzeń przeglądarki,
  prywatność, warstwa wizualna i decyzje techniczne.
product: Danaco Core CRS
version: v0.2.0
date: 16.09.2026
mark: Danaco Core CRS
---
<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->

# Danaco Lynx — architektura

Firmowa przeglądarka Grupy Danaco: powłoka na silniku Chromium poprzez
**Electron 41.x**, z wbudowanym **modułem Danaco AI** pracującym na czterech
kontach subskrypcyjnych jednocześnie.

## Spis treści

1. [Diagram modułów](#1-diagram-modułów)
2. [Moduł Danaco AI](#2-moduł-danaco-ai)
3. [Rdzeń przeglądarki](#3-rdzeń-przeglądarki)
4. [Prywatność i bezpieczeństwo](#4-prywatność-i-bezpieczeństwo)
5. [Warstwa wizualna](#5-warstwa-wizualna)
6. [Strony wewnętrzne](#6-strony-wewnętrzne)
7. [Struktura katalogów](#7-struktura-katalogów)
8. [Testy](#8-testy)
9. [Pułapki potwierdzone w praktyce](#9-pułapki-potwierdzone-w-praktyce)
10. [Co świadomie zostało poza zakresem](#10-co-świadomie-zostało-poza-zakresem)

---

## 1. Diagram modułów

```
┌──────────────────────────── PROCES GŁÓWNY (Node) ─────────────────────────────┐
│  main.js — cykl życia, BaseWindow, układ widoków, 5 menu, ~40 skrótów, IPC    │
│    ├── karty.js        1 karta = 1 WebContentsView; przypinanie, wyciszanie,  │
│    │                   usypianie, grupy, powiększenie, podział, kosz, sesja   │
│    ├── protokol.js     schemat lynx:// — 20 stron + wspólny arkusz stylu    │
│    ├── certyfikaty.js  'certificate-error' → blokada + wyjątki per host        │
│    ├── mieszana-tresc.js  zasoby http na stronie https — stan kłódki          │
│    ├── blokada.js      tarcza prywatności — filtr żądań do domen śledzących    │
│    ├── uprawnienia.js  kamera/mikrofon/położenie — domyślnie ODMOWA           │
│    ├── rozszerzenia.js menedżer wtyczek Chrome MV3                            │
│    ├── hasla.js        menedżer haseł na kluczu systemowym (safeStorage)      │
│    ├── historia.js  zakladki.js  pobierania.js      rdzeń przeglądania        │
│    ├── zakladki-pliki.js  wymiana zakładek z Chrome/Firefox/Edge (Netscape)   │
│    ├── dane-witryn.js  zadania.js  spis danych witryn i menedżer zadań        │
│    ├── grupy.js  przestrzenie.js  notatki.js  zrzuty.js    narzędzia pracy    │
│    ├── czytnik.js      wyciąg treści artykułu (zasila czytnik i moduł AI)     │
│    ├── magazyn.js      wspólny magazyn JSON: zapis atomowy, prawa 0600        │
│    ├── ustawienia.js   magazyn ustawień z kontrolą typu i zbioru wartości     │
│    └── ai-rdzen.js     klient WS rdzenia Danaco AI — CZTERY TORY KONT         │
│                                                                               │
│  preload.js        most contextBridge dla powłoki UI (window.lynx)            │
│  preload-karta.js  most lynx:// (window.lynxWewnetrzne) + agent haseł na WWW  │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ IPC (invoke / send)
┌───────────────────────────────────┴───────────────────────────────────────────┐
│                            RENDERERY (Chromium)                               │
│  Widok powłoki UI (ui/index.html) — pokrywa całe okno                         │
│    ├── ui/interfejs.js             pasek kart, omnibox, warstwy, znajdź       │
│    ├── ui/moduly/panel-ai.js       cztery tory, 6 narzędzi kontekstu strony   │
│    ├── ui/moduly/paleta.js         paleta poleceń (Ctrl+K)                    │
│    ├── ui/moduly/tekst-odpowiedzi.js  formatowanie odpowiedzi (bez innerHTML) │
│    ├── ui/moduly/powiadomienia.js  komunikaty powłoki                         │
│    ├── ui/tokens.css               tokeny marki --dn-* (jasny i ciemny)       │
│    └── ui/styl.css                 powłoka — WYŁĄCZNIE na tokenach            │
│                                                                               │
│  Widoki kart (WebContentsView, po jednym na kartę) — nad widokiem UI,         │
│  wycięte tak, by pasek (84/116 px, w gęstości zwartej 70/96) i panel AI       │
│  (400 px) pozostały widoczne                                                  │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ WebSocket (proces główny)
                    danaco-lynx-ai  ws://10.66.0.1:8791  (WireGuard)
                    4 × sesja Claude Code CLI, po jednej na konto
```

## 2. Moduł Danaco AI

### Cztery tory kont

Panel boczny pokazuje **cztery zakładki kont**. Każdy tor ma po stronie serwera
własną, długożyjącą sesję Claude Code CLI z własnym `CLAUDE_CONFIG_DIR`, więc:

- cztery biegi mogą iść **jednocześnie** (zmierzone: 2,8 s zamiast ~8 s szeregowo),
- tory **nie dzielą** pamięci rozmowy — każdy prowadzi własny wątek,
- wyczerpanie limitu jednego konta **nie zatrzymuje** pozostałych.

Panel odbiera strumienie **wszystkich** torów, także tych niewidocznych —
przełączenie zakładki pokazuje bieg, który szedł w tle. Kropka przy nazwie toru
sygnalizuje stan: zielona (gotowy), bursztynowa pulsująca (pracuje), czerwona
(niezalogowane albo wyczerpany limit).

Rdzeń, protokół i konfiguracja: `/srv/projects/danaco-lynx/environments/production/current/services/lynx/ai/CZYTAJ.md`.

### Dlaczego osobny rdzeń, a nie `danaco-eadmin-core`

`danaco-eadmin-core` (port 8790) trzyma **jedną wspólną** sesję e-Administratora
dla Lynxa, Danaco Mail i aplikacji mobilnej — model M1 „jeden e-Administrator
wszędzie". To jest jego zadanie i tak zostaje. Moduł AI przeglądarki potrzebuje
**wielu kont naraz**, stąd `danaco-lynx-ai` na porcie 8791.

Protokoły są zgodne w warstwie ramek biegu. Wskazanie adresu `ws://10.66.0.1:8790`
w ustawieniach łączy przeglądarkę ze starym rdzeniem — pole `tor` jest tam
ignorowane i wszystko trafia do wspólnej sesji. Dotychczasowy klient
`eadmin-rdzen.js` zostaje w drzewie jako implementacja odniesienia tej ścieżki;
`main.js` używa `ai-rdzen.js`.

W tej samej roli został `ui/eadmin/lacznik.js` — łącznik **HTTP** panelu z 0.1.0.
Powłoka 0.2.0 go **nie ładuje** (`ui/index.html` nie ma do niego odwołania,
`ustawienia.js` trzyma tylko klucze, których on używał). Jego test
(`app/test/lacznik.test.mjs`, 5 sprawdzeń) pilnuje więc implementacji
odniesienia, a nie ścieżki, którą chodzi produkt — warto o tym pamiętać,
czytając łączną liczbę sprawdzeń.

### Narzędzia kontekstu strony

Sześć przycisków nad wątkiem: **Streszcz**, **Wyjaśnij** (zaznaczenie),
**Tłumacz**, **Tabela**, **Ryzyka**, **Pytanie**. Każdy pobiera treść przez
`czytnik.js`, dokleja gotowe polecenie i wysyła do wybranego toru.

**Treść strony trafia do modelu wyłącznie na jawne polecenie** — użycie narzędzia
albo włączenie przycisku kontekstu przy polu polecenia. Domyślnie nie jest
dołączana; ustawienie `aiKontekstDomyslnie` to zmienia.

Do modelu idzie **wyciąg czytnika**, nie surowy HTML: bez nawigacji, reklam
i skryptów. Mniej tokenów i lepsza odpowiedź.

### Wyczerpany limit konta

Po ramce `blad` z kodem `limit_konta` panel sam przechodzi na pierwszy wolny,
zalogowany tor i powtarza na nim ostatnie polecenie (panel trzyma je per tor).
Wcześniej operator dostawał komunikat „przełącz tor przyciskiem u góry" i musiał
przepisać polecenie ręcznie — przy czterech kontach to była praca dla człowieka
bez powodu. **Uwaga:** ścieżka jest sprawdzona przeglądem kodu, nie biegiem na
wyczerpanym koncie — wywołanie limitu wprost zużyłoby cudzą subskrypcję.

### Trwałość rozmów

Historia każdego toru leży w katalogu jego konta (`historia-rozmowy.json`,
prawa 0600, zapis atomowy przez `.tmp` + `replace`) i wraca po restarcie
usługi; wcześniej żyła wyłącznie w pamięci procesu, więc restart kasował
cztery wątki rozmowy. Bufor jest przycinany do 200 wpisów — wcześniej rósł
bez ograniczenia (audyt 16.09.2026).

### Rola modelu

`konfiguracja/system-lynx.md` po stronie rdzenia nadaje modelowi rolę asystenta
przeglądarki: odpowiada zwięźle, po polsku, nie sięga po narzędzia systemowe przy
pytaniach o treść strony, nie zmyśla terminów, kwot i sygnatur, nie wydaje opinii
prawnych. **Bez tego pliku model zachowuje się jak agent kodu** — sprawdzone:
na pytanie o produkt uruchamiał `Bash` i przeszukiwał katalog roboczy.

### Odpowiedzi w panelu

`ui/moduly/tekst-odpowiedzi.js` zamienia lekki markdown modelu na drzewo węzłów:
nagłówki, listy, wyróżnienia, kod w linii i bloki kodu. Buduje **wyłącznie**
przez `createElement`/`textContent` — nigdzie nie ma `innerHTML`, więc treść
odpowiedzi nigdy nie staje się znacznikami.

Każda odpowiedź modelu ma przycisk **Kopiuj** (widoczny przy najechaniu, a przy
przejściu klawiaturą — po otrzymaniu fokusu). Kopiuje **tekst źródłowy wpisu**,
nie zawartość sformatowanego węzła: po sformatowaniu giną znaki końca linii,
a kopiuje się właśnie po to, żeby wkleić gdzie indziej. Schowek obsługuje proces
główny (`schowek:zapisz` → `clipboard.writeText`), bo renderer powłoki nie ma
dostępu do schowka systemowego.

## 3. Rdzeń przeglądarki

### Karty przez WebContentsView (nie `<webview>`)

Tag `<webview>` jest odradzany przez zespół Electrona. Każda karta to osobny
`WebContentsView`; menedżer (`karty.js`) steruje widocznością i geometrią.

Możliwości karty: **przypinanie** (przypięta jest chroniona przed zamknięciem
i nie jest usypiana), **wyciszanie** ze wskaźnikiem dźwięku, **usypianie**
kart bezczynnych dłużej niż próg z ustawień (`uspianieMinuty`: 5, 15, 30, 60,
120 albo 240 minut; domyślnie 30) (zwalnia pamięć renderera, zapamiętując
adres powrotu), **grupy** z barwami z palety marki i **zwijaniem** (zwinięta grupa zajmuje w pasku jeden żetonik z liczbą kart; stan `zwinieta` leży w `grupy.json`, a zmiana rejestru wraca do powłoki kanałem `ui:grupy-zmiana`; usunięcie grupy zdejmuje ją z kart — `karty.zdejmijGrupe` — a powłoka doczytuje rejestr najwyżej raz na stan, żeby osierocona grupa nie wciągnęła jej w nieskończone przerysowanie), **powiększenie** w 15 krokach, pamiętane per witryna,
**widok dzielony** (dwie karty obok siebie), **kosz** 25 ostatnio zamkniętych
(Ctrl+Shift+T), **przeciąganie** w pasku, **duplikowanie**, zamykanie pozostałych,
zamykanie na prawo i **zamykanie duplikatów** (z każdego adresu zostaje
pierwsza karta; przypięte i prywatne zostają nietknięte).

### Pasek kart pod myszą

Kółko myszy nad paskiem kart przechodzi między kartami (w górę — poprzednia,
w dół — następna), z odstępem 120 ms, żeby jeden ruch kółka nie przeskoczył
połowy paska. Menu podręczne karty zamyka też **karty na lewo** od wskazanej —
karty przypięte zostają, tak jak przy zamykaniu na prawo.

### Menu podręczne strony

`menu-strony.js` buduje menu z tego, w co Operator kliknął. Odsyłacz: otwarcie
w nowej karcie, **w widoku dzielonym**, w karcie prywatnej, skopiowanie adresu,
**dodanie odsyłacza do zakładek**, **odłożenie na listę do przeczytania**
(obie pozycje biorą tytuł z treści odsyłacza i meldują, gdy adres już tam jest),
otwarcie w domyślnej przeglądarce. Obraz: otwarcie, **skopiowanie obrazu do
schowka**, skopiowanie adresu, zapis.
Pole edycyjne: **podpowiedzi pisowni** (do pięciu, na samej górze — przy
błędnym słowie to jedyne, po co sięga się prawym przyciskiem) wraz z „Dodaj
do słownika", dalej komplet operacji schowka. Zawsze: nawigacja, odświeżenie,
skopiowanie adresu strony, **dodanie lub zdjęcie zakładki**, **zrzut strony**,
**zapis strony na dysk** (kompletny HTML, `Ctrl+S`), **wydruk do PDF**,
**drukowanie**, podejrzenie źródła, zbadanie elementu i konsola strony.
Wideo pod kursorem dostaje **obraz w obrazie**.

Pozycje zależne od kontekstu okna pojawiają się tylko tam, gdzie działają:
okno witryny-aplikacji nie ma paska zakładek ani widoku dzielonego, więc nie
dostaje tych trzech pozycji — menu sprawdza obecność akcji, a nie nazwę okna.

Przy **zaznaczonym tekście** dochodzą pozycje Danaco: wyszukanie frazy w wybranej
wyszukiwarce, **wyszukanie w Danaco LEX**, **wyjaśnienie w panelu Danaco AI**
(panel otwiera się sam, fragment idzie jako gotowe polecenie),
**przetłumaczenie na polski** tą samą drogą, tylko z innym poleceniem,
**skopiowanie jako cytat z odsyłaczem do źródła** (`> fragment`
i `— [tytuł](adres)`) oraz **zapis jako notatka** z adresem źródła
i etykietą „wycinek".

### Omnibox

`karty.js:_zinterpretuj()`: `lynx://` (tylko biała lista) → strona wewnętrzna;
`http(s)://` → URL wprost; tekst wyglądający jak domena → `https://` + tekst;
pozostałe → wyszukiwarka (6 do wyboru, w tym Danaco LEX). Schematy `file:`,
`data:`, `javascript:` są odrzucane.

Karty mają włączony **wbudowany czytnik PDF Chromium** (`plugins: true`
w `webPreferences`). W Electronie jest domyślnie wyłączony, więc pismo w PDF
nie otwierało się w karcie, tylko szło do pobrań. To nie są wtyczki
NPAPI/PPAPI — tych Chromium nie ma już wcale.

Plik z dysku otwiera się **inną drogą**: `Ctrl+O`, pozycja „Otwórz plik…"
w menu Plik albo wpis palety poleceń otwierają okno systemowe, a wybrany plik
trafia do nowej karty jako `file://` (`main.js:otworzPlikZDysku`). Wklejony
adres `file:` dalej jest odrzucany — różnica jest w tym, kto wskazał plik:
Operator w oknie wyboru, a nie cudza treść w schowku. Tą samą drogą idzie
**plik upuszczony na pasek powłoki** (do pięciu naraz): ścieżkę daje
`webUtils.getPathForFile` w preloadzie, a proces główny i tak sprawdza, czy
wskazuje istniejący plik — katalog ani byle ciąg do karty nie trafi.

**Skróty wyszukiwarek** (`ustawienia.js:rozpoznajSkrot`): pierwsze słowo frazy
może wskazać wyszukiwarkę z pominięciem domyślnej — `lex`, `g`, `dd`, `b`,
`br`, `sp`. „lex podatek VAT" idzie prosto do Danaco LEX.

**Podpowiedzi** przy pisaniu pochodzą z siedmiu źródeł: strony wewnętrzne,
**otwarte karty** (adres `karta:<id>` przełącza fokus zamiast otwierać drugi
raz), zakładki, **notatki**, **lista do przeczytania**, historia i sama
wyszukiwarka; trafienie skrótu ląduje na pierwszym miejscu, podpisane nazwą
wyszukiwarki. Ten sam adres pokazuje się raz, spis ma najwyżej 12 pozycji,
a sterowanie idzie strzałkami i Enterem.

### Przestrzenie robocze i sesja

`przestrzenie.js` zapisuje nazwany zestaw kart (sprawa, klient, projekt) i
odtwarza go jednym kliknięciem — bez zamykania tego, co już otwarte. Osobno
zapisywana jest sesja ostatniego zamknięcia; przy starcie karty wracają
(ustawienie `przywracajSesje`). Karty prywatne nie są zapisywane.

Sesja poprzedniego uruchomienia idzie na bok przy starcie
(`odlozPoprzedniaSesje`), więc polecenie **Przywróć poprzednią sesję** (menu
Narzędzia i paleta) otwiera to, co było otwarte ostatnim razem, a nie kopię
tego, co widać teraz.

Sesja zapisuje się **nie tylko przy zamykaniu okna**, ale i w tle co 30 sekund,
gdy zestaw kart się zmienił (`zapiszSesjeJesliSieZmienila` w `main.js`). Bez
tego awaria albo zabicie procesu zabierały wszystkie otwarte karty — zdarzenie
`close` wtedy nie przychodzi. Sprawdzone twardym zabiciem procesu: trzy karty
wróciły po ponownym starcie.

### Przestrzeń jako zmiana kontekstu

Strona przestrzeni ma dwa przyciski: **Dołóż karty** (dawne zachowanie) oraz
**Przełącz na tę przestrzeń**, które po odtworzeniu zestawu zamyka pozostałe
karty (przypięte zostają). Bez tego przestrzeń tylko dosypywała karty do stosu
i nie była zmianą kontekstu (audyt 16.09.2026).

### Gdzie lądują pobrane pliki

Domyślnie pobranie idzie bez okna dialogowego do katalogu systemowego,
a kolizje nazw rozwiązuje przyrostek `(2)`. Operator może w ustawieniach
wskazać **własny katalog** (przycisk „Wskaż katalog…" otwiera okno systemowe —
ręcznie wpisana ścieżka to droga do literówki, która ujawnia się dopiero przy
pierwszym pobraniu) albo włączyć **pytanie o miejsce zapisu** przy każdym
pobraniu; wtedy moduł nie ustawia ścieżki i okno zapisu pokazuje Chromium.
Wskazany katalog, którego nie ma na dysku, jest pomijany — plik trafia wtedy
do katalogu systemowego, zamiast przepaść.

### Zapamiętane powiększenia

Powiększenie ustawione na stronie zapisuje się per host (`powiekszenia.json`)
i wraca przy kolejnym wejściu. Strona `lynx://dane-witryn` pokazuje pełny spis
tych wpisów i pozwala zdjąć każdy z nich — otwarte karty tej witryny wracają
wtedy do 100% od razu, bez czekania na ponowne wejście.

### Pisownia

Electron domyślnie włącza sprawdzanie pisowni **po angielsku** i sam ściąga
słownik z sieci — o językach decyduje więc ustawienie Operatora, a nie wartość
domyślna silnika: `pisowniaWlaczona` i `pisowniaJezyki` (`pl`, `pl+en`, `en`)
trafiają do sesji przez `setSpellCheckerLanguages`. Wyłączenie znosi i
sprawdzanie, i pobieranie słownika. Zmiana działa od razu, bez restartu.

### Pobieranie z karty prywatnej

Sesja kart prywatnych (`lynx-prywatna`) ma teraz własną obsługę
`will-download`: pobranie trafia do menedżera i widać jego postęp, ale po
zakończeniu **nie** idzie ani do historii pobrań, ani do `pobierania.json` —
tak samo, jak karta prywatna nie zostawia wpisu w historii przeglądania. Wpis
niesie pole `prywatne`, a strona pobrań dopisuje przy nim wprost, że zniknie
z listy. Wcześniej sesja prywatna nie miała żadnej obsługi pobierania
(audyt 16.09.2026).

### Kopiowanie hasła ze schowkiem, który się czyści

`lynx://hasla` ma przy każdym wpisie „Kopiuj hasło". Hasło idzie do schowka
przez proces główny (`hasla:kopiuj`), a po **30 sekundach** schowek jest
czyszczony — ale tylko wtedy, gdy wciąż zawiera dokładnie to hasło: jeśli
w międzyczasie ktoś skopiował co innego, nie ruszamy jego pracy. Bez tego
hasło zostawałoby w schowku do końca sesji systemowej.

### Przywrócenie ustawień domyślnych

`lynx://ustawienia` ma przycisk „Przywróć domyślne" (z potwierdzeniem).
`ustawienia.przywrocDomyslne()` zeruje wszystko **poza** tokenami i adresami
usług (`aiToken`, `rdzenToken`, `aiUrl`, `aiUrlZapasowy`, `rdzenUrl`) — inaczej
wyczyszczenie wyglądu odcinałoby stację od rdzenia AI.

### Token rdzenia AI nie jest wpisany w pakiet

Do wydania nie trafia żaden sekret. `ai-rdzen.js` rozstrzyga token w tej
kolejności: ustawienie Operatora (`aiToken` z `lynx://ustawienia`, pole hasłowe),
zmienna środowiskowa `LYNX_AI_TOKEN`, a potem pliki — po kolei:
`<userData>/ai-token` (zakłada Operator na stacji),
`konfiguracja-wydania/token` w katalogu programu lub w zasobach pakietu
(**wstrzykiwany przy budowie wydania**, katalog jest w `.gitignore`, więc sekret
nigdy nie wchodzi do repozytorium) i wreszcie `ai/konfiguracja/token` na
maszynie z usługą (prawa 0600/0640, właściciel usługi). Instalacja
bezobsługowa z decyzji Operatora zostaje: pakiet nadal niesie token, tylko jego
źródłem jest plik wstrzykiwany przy budowie, a nie stała w kodzie. Brak tokenu jest
zapisywany w dzienniku jako ostrzeżenie z instrukcją, a nie cichą odmową
połączenia. Wcześniej `ustawienia.js` miał token operatora jako wartość
domyślną, więc każde wydanie rozdawało działający sekret (audyt 16.09.2026).

Token rdzenia e-Administratora (`rdzenToken`, port 8790) jest rozstrzygany
osobno i **nigdy nie jest wysyłany do rdzenia AI**: ustawienie Operatora,
zmienna `LYNX_RDZEN_TOKEN`, plik `danaco-hub/eadmin-core/konfiguracja/token`.
To dwie różne usługi z własnymi sekretami — wysłanie tokenu eAdmina do usługi AI
kończy się odmową uwierzytelnienia i stanem `offline` panelu.

Kanał do rdzenia idzie po `ws://` bez TLS **świadomie**: usługa nasłuchuje
wyłącznie na `127.0.0.1` i na adresie WireGuard `10.66.0.1`, a `0.0.0.0` jest
twardo odrzucane w `serwer.py`. Ruch nie opuszcza pętli zwrotnej ani tunelu.

### Historia do arkusza

Strona `lynx://historia` filtruje wpisy frazą i **zakresem dat** (pola „od"
i „do", dzień końcowy liczy się cały; datę spoza formatu `RRRR-MM-DD` moduł
pomija, zamiast pokazywać pustą listę). Zapisuje przy tym to, co widać
na ekranie — razem z obu filtrami — do pliku CSV: separator średnik, UTF-8 z BOM, wiersze CRLF,
cudzysłów podwojony wg RFC 4180. Arkusz otwiera taki plik bez kreatora
importu — kancelaria rozlicza z niego czas pracy. Nazwę pliku wybiera
`dialog.showSaveDialog`, a wpisy składa `historia.csv`.

### Przeniesienie pracy na inny komputer

`dane.js` zapisuje do jednego pliku JSON zakładki, notatki, listę do przeczytania,
przestrzenie robocze, grupy kart, **konta wraz z personalizacją** (barwy elementów,
wstążka narzędzi, układ kart, kafle i widżety pulpitu wraz z adresami źródeł)
oraz ustawienia wyglądu. **Plik nie zawiera haseł**
(szyfruje je klucz systemowy konkretnej stacji) **ani tokenów dostępu** — lista
przenoszonych ustawień jest jawną białą listą w module, a test pilnuje, żeby
w pliku nie było `aiToken`, `rdzenToken` ani hasła.

Import **dokłada** dane do bieżących i niczego nie kasuje: zakładki i pozycje
listy do przeczytania są odsiewane po adresie, notatki, przestrzenie i grupy
dopisywane jako nowe wpisy. Konto z pliku trafia do konta o tej samej nazwie
(bez rozróżniania wielkości liter), a gdy takiego nie ma — zakładane jest nowe,
puste konto z samym wyglądem; sesji Chromium ani haseł plik nie niesie.
Wersja pliku podskoczyła do `2`. Plik obcego produktu albo z nowszego wydania jest
odrzucany. Obsługa w `lynx://ustawienia`, sekcja „Dane przeglądania".

### Notatnik, lista do przeczytania, zrzuty

`notatki.js` — notatki z etykietami i adresem źródła; tryb czytnika zapisuje
artykuł jednym przyciskiem. Lista do przeczytania z oznaczaniem. Notatkę
da się **wynieść z przeglądarki jako plik `.md`** (przycisk „Zapisz jako plik
.md" w edytorze): nagłówek z tytułem, pod nim wiersz źródła, daty i etykiet,
dalej nietknięta treść. Nazwa pliku powstaje z tytułu — bez znaków
diakrytycznych i bez znaków, na które krzywi się którykolwiek system plików
(`notatki.js:doMarkdown`, `notatki.js:nazwaPliku`).
`zrzuty.js` — **zrzut całej strony**, nie tylko widocznego obszaru: `capturePage`
łapie wyłącznie to, co widać w oknie, więc sięgamy po protokół debugowania
Chromium i `Page.captureScreenshot` z `captureBeyondViewport` (zmierzone:
1425 × 8820 px przy oknie treści ~1600 × 760 px). Gdy debugger jest zajęty —
na przykład przez otwarte narzędzia deweloperskie — zapisujemy widoczny obszar
i odnotowujemy to w dzienniku. Wydruk do PDF przez `printToPDF`; pliki
w `userData/zrzuty`, wpisy w menedżerze `lynx://zrzuty`.

**Drukowanie** (`Ctrl+P`) idzie na drukarkę systemową przez `webContents.print()`
— okno wyboru drukarki pokazuje Chromium. Zapis do PDF ma osobne polecenie
(`Ctrl+Alt+P`); wcześniej `Ctrl+P` po cichu zapisywał plik, co odbiegało od tego,
czego użytkownik oczekuje po tym skrócie w przeglądarce. Anulowanie okna nie
jest błędem i nie generuje powiadomienia.

### Konsola strony, inspekcja i podgląd sieci

Dok u dołu okna (`Ctrl+Shift+J`, menu Lynx, menu podręczne strony) ma dwie
zakładki. **Konsola** pokazuje komunikaty `console.*` aktywnej karty z bufora
w procesie głównym (400 wpisów na kartę, zdarzenie `console-message`), filtr
poziomu i treści oraz wiersz poleceń wykonywany na stronie. Wyrażenie idzie
przez `executeJavaScript` **jako skrypt**, nie przez `eval()` — strony
`lynx://` mają CSP bez `'unsafe-eval'` i `eval` by tam nie przeszedł.
**Sieć** (`siec.js`) zbiera zapytania sesji przez `onSendHeaders`,
`onCompleted` i `onErrorOccurred` — metoda, status, rodzaj zasobu, rozmiar
z `content-length`, czas odpowiedzi; zablokowane przez tarczę widać jako
`ERR_BLOCKED_BY_CLIENT`. Kliknięcie wiersza kopiuje zapytanie jako polecenie
`curl`, a wybór **Łącze** emuluje pracę bez sieci albo na 3G. Emulacja idzie
przez CDP (`Network.emulateNetworkConditions` na `webContents.debugger`),
ponieważ sesyjne `enableNetworkEmulation` **nie zatrzymuje żądań** — sprawdzone
na `example.com`: żądanie w trybie offline i tak kończyło się kodem 200. Gdy
DevTools karty są otwarte, trzymają debugger dla siebie i panel mówi o tym
wprost zamiast milczeć. Proces główny kurczy obszar karty o wysokość doku,
więc panel niczego nie zasłania. Przycisk **Kopiuj** zrzuca widoczną
zawartość do schowka, a **Zapytaj AI** wysyła ostatnie błędy konsoli albo
nieudane zapytania do panelu Danaco AI razem z adresem strony — operator nie
przepisuje ich ręcznie. Trzecia zakładka **Magazyn** pokazuje ciasteczka
bieżącego adresu oraz klucze `localStorage` i `sessionStorage` (wartości
skracane do 300 znaków, żeby przez IPC nie szedł cały stan aplikacji webowej)
i pozwala usunąć pojedynczy wpis.

Pełne DevTools Chromium otwiera `F12` albo `Ctrl+Shift+I`, a menu podręczne
strony ma „Zbadaj element" i „Pokaż źródło strony". **Dokowanie idzie przez
własny widok gospodarza**: `setDevToolsWebContents` plus tryb `detach`, bo przy
`BaseWindow` + `WebContentsView` wbudowane tryby dokowane bywają ignorowane
(`isDevToolsOpened()` zostawało `false`). Menedżer kart rozmieszcza panel
narzędzi razem z kartami — prawa albo dolna połowa obszaru treści.

### Konta użytkownika

`konta.js` trzyma listę kont w `konta.json`, a **każde konto ma własny katalog
danych** (`userData/konta/<id>`; konto główne zostaje w korzeniu profilu, żeby
dane sprzed wprowadzenia kont nie zniknęły). Przełączenie konta wywołuje
`wczytajDaneKonta()`, które podpina `historia`, `zakladki`, `grupy`,
`przestrzenie`, `notatki`, `zrzuty`, `hasla`, `aplikacje` i powiększenia do
katalogu nowego konta — zmienia się cały zestaw danych, nie tylko skórka.

Konto inne niż główne dostaje też **własną sesję Chromium**
(`persist:konto-<id>`): ciasteczka, magazyny stron i pamięć podręczna są
osobne, więc jedno konto nie widzi zalogowań drugiego. Konto główne zostaje na
sesji domyślnej, żeby zalogowania sprzed wprowadzenia kont nie przepadły.

Personalizacja konta: barwa akcentu (nadpisuje token `--dn-zloto-500`
w powłoce), motyw, widoczność przycisków wstążki oraz układ pulpitu
(widżety, własne kafle, miasto pogody, adres skrzynki).

### Kolejność zakładek

`zakladki.przesun(id, krok)` przesuwa wpis o jedną pozycję w liście, a pasek
zakładek i menedżer czytają tę samą kolejność — więc uporządkowanie w menedżerze
(`↑`/`↓` w wierszu, z nazwą zakładki w `aria-label`) porządkuje też pasek. Bez
tego jedyną kolejnością była kolejność dodawania, a przeciąganie myszą i tak nie
działa w liście budowanej bez HTML5 drag-and-drop.

### Wyszukiwarki własne

Obok sześciu wbudowanych (`WYSZUKIWARKI` w `ustawienia.js`) Operator może dodać
własne na `lynx://ustawienia`: `wyszukiwarkiWlasne` to lista
`{klucz, nazwa, adres}` — do 20 pozycji. **Klucz jest zarazem skrótem
omniboksu**, więc jest obcinany do liter i najwyżej 10 znaków i nie może pokryć
skrótu wbudowanego (`g`, `dd`, `lex`…) ani klucza wbudowanej wyszukiwarki.
Adres musi być `http(s)`. Wpisy niespełniające tych warunków są odsiewane przy
zapisie, a nie przy użyciu. `wyszukiwarki()` zwraca listę pełną i po niej idzie
zarówno wybór domyślnej, jak i rozpoznanie skrótu w omniboksie.

### Nagłówki żądania w podglądzie sieci

`siec.js` zapamiętuje przy każdym żądaniu nagłówki wysłane i nagłówki
odpowiedzi — po 24 na żądanie, nazwa do 60 i wartość do 300 znaków, żeby bufor
został podglądem, a nie archiwum. W doku podwójne kliknięcie wiersza rozwija je
pod nim, pojedyncze nadal kopiuje polecenie `curl`. Bez tego jedyną drogą do
nagłówków były pełne DevTools.

### Decyzje uprawnień pod kłódką

Panel kłódki wymienia decyzje uprawnień **tej** witryny (kamera, mikrofon,
położenie…) razem z przyciskiem „Cofnij", który zdejmuje decyzję — strona
zapyta ponownie. Wcześniej jedyną drogą był menedżer `lynx://uprawnienia`,
a decyzji szuka się tam, gdzie widać kłódkę.

### Favikony na pasku zakładek

Pasek zakładek pokazuje favikonę obok tytułu. Bierze ją z tej samej pamięci
podręcznej, co karty (`favikony.js`, klucz to host), a gdy hosta tam nie ma —
z `/favicon.ico` w korzeniu witryny. Pasek nie czeka na sieć: przycisk powstaje
z samym tytułem, a ikona dokłada się, kiedy przyjdzie. Brak ikony to `null`,
nie błąd.

### Przełącznik kont pod przyciskiem konta

Przycisk konta w pasku kart otwiera menu z listą kont (aktywne ze znakiem ✓)
i pozycją „Zarządzaj kontami…". Przełączenie idzie jednym kliknięciem; wcześniej
przycisk prowadził wyłącznie na `lynx://konta`, więc zmiana konta zajmowała
trzy kroki.

### Karty per konto

`personalizacja.karty` trzyma dwie decyzje konta: układ paska kart
(`pionowo`) i usypianie nieaktywnych kart (`uspianie`). Każda ma trzy wartości:
puste („jak w ustawieniach"), `tak`, `nie` — inne są odsiewane w `konta.js`.
Przełączenie konta zapisuje wartość konta do ustawień globalnych i od razu
rozmieszcza okno, więc kolumna kart pojawia się bez restartu; puste zostawia
ustawienie globalne nietknięte.

### Okno aplikacji witryny wraca na swoje miejsce

`aplikacje.js` zapisuje rozmiar i położenie okna przy jego zamknięciu
(`wpis.okno` w `aplikacje.json`) i odtwarza je przy następnym uruchomieniu,
z dolnym ograniczeniem 480×360, żeby uszkodzony wpis nie dał okna bez treści.

### Barwy poszczególnych elementów konta

Personalizacja konta obejmuje nie tylko barwę akcentu, ale i **barwy sześciu
elementów powłoki**: tło okna, powierzchnie, panele, tekst, obrysy i pasek
narzędzi (`personalizacja.barwy`, strona `lynx://konta`). Spis kluczy jest
zamknięty w `konta.js` (`BARWY_ELEMENTOW` → zmienne `--dn-*`), a wartość musi
mieć zapis `#rgb`/`#rrggbb` — strona nie wstrzyknie do arkusza dowolnej
zmiennej ani dowolnego tekstu. Pusta wartość znaczy „barwa z motywu" i zdejmuje
nadpisanie (`removeProperty`), więc powrót do motywu jest zawsze możliwy jednym
przyciskiem.

### Pulpit i integracje

Strona startowa czyta personalizację konta i pokazuje widżety: **pogodę**
(open-meteo, bez klucza; zapytanie zawiera wyłącznie nazwę miasta, odpowiedź
trzymana 15 minut), **skrzynkę** (kafel wejścia, a przy podanym własnym źródle
JSON także licznik, podgląd nagłówków i **przycisk „Odśwież"**, który pyta
źródło od razu, bez czekania na budzik pulpitu), **notatnik** (pięć ostatnich notatek, kafel znika bez notatek), **YouTube**
(pole szukania i ostatnie
filmy z historii), **Danaco LEX** (szukanie w bazie aktów prosto z kafla)
**aplikacje witryn** (do pięciu, uruchamiane jednym kliknięciem prosto
z pulpitu) i **usługi Danaco**.
Po dane z sieci chodzi proces główny (`pulpit.js`) — strony `lynx://` mają CSP
bez połączeń wychodzących. Pulpit bywa otwarty godzinami, więc liczby
odświeżają się same **co pięć minut** i tylko wtedy, gdy karta jest widoczna;
pogoda i tak ma w procesie głównym pamięć podręczną na 15 minut.

Źródło poczty to adres http(s) zwracający JSON. Rozpoznawane pola (polskie
i angielskie nazwy równoważne): `nieprzeczytane`/`unread` — licznik,
`tytul`/`title` — podpis kafla, `skrzynka`/`mailbox` — adres do otwarcia po
kliknięciu, `wiadomosci`/`messages` — lista, z której kafel bierze **pięć**
pierwszych pozycji i pokazuje `nadawca`/`from`, `temat`/`subject`,
`data`/`date` oraz `nieprzeczytana`/`unread`. Treści wiadomości podglądem nie
są pobierane; pola są skracane (nadawca 120, temat 160, data 40 znaków), żeby
błędne źródło nie rozsadziło kafla. Brak obu pól — licznika i listy — jest
raportowany na kaflu jako błąd źródła, nie milczeniem.

**Źródło chronione.** Jeżeli w katalogu konta leży plik `poczta-token`, jego
treść idzie w nagłówku `Authorization: Bearer …` przy każdym odpytaniu źródła.
Token leży w pliku, a nie w ustawieniach, bo plik ustawień wędruje przy
przenoszeniu profilu (`lynx://ustawienia` → Dane przeglądania) i sekret nie ma
prawa z nim jechać. Bez pliku zapytanie idzie bez nagłówka — źródło publiczne
działa tak jak dotąd.

### Naprawy po audycie wielomodułowym (16.09.2026)

Sześć równoległych audytów (interfejs, doświadczenie, funkcje, AI, jakość,
bezpieczeństwo) z osobnym weryfikatorem dla każdego zakresu dało 68 ustaleń:
48 potwierdzonych, 19 częściowych, 1 obalone. Naprawione od razu:

- **Panel AI zakrywał pasek narzędzi.** Panel zaczyna się pod paskiem
  (`top: var(--wysokosc-paska)`), a powłoka mierzy wysokość paska i podaje ją
  jako zmienną CSS — tej samej zmiennej używają menu, podpowiedzi omniboksu
  i pasek znajdowania, więc przy kartach pionowych i pasku zakładek nie
  rozjeżdżają się już z paskiem.
- **Odznaka pobierań nigdy się nie zapalała:** powłoka liczyła stan `trwa`,
  a moduł emituje `w-toku`.
- **Nieudana nawigacja i awaria renderera** kończyły się pustą kartą bez słowa;
  teraz `did-fail-load` i `render-process-gone` dają powiadomienie z przyczyną.
- **Konsola w motywie ciemnym** używała tokenów `-txt` (dla jasnego tła);
  zamienione na warianty `-fg` — kontrast wrócił nad próg AA.
- **Wiersz poleceń zablokowany na stronach `lynx://`** — mają uprzywilejowany
  most do haseł i ustawień, więc wklejony skrypt nie ma tam czego szukać.
- **Pasek kart z klawiatury:** roving `tabindex`, strzałki, Home/End, Enter,
  Delete oraz `scrollIntoView` aktywnej karty.
- **Karta prywatna wobec modelu:** `ai:kontekst-strony` i pozycja „Streść
  w Danaco AI" odmawiają, gdy aktywna karta jest prywatna — rdzeń zapisuje
  polecenia na dysku serwera, więc treść takiej karty nie może tam trafić.
- **Kolejka offline AI** ma górną granicę 50 poleceń (najstarsze odrzucane
  z komunikatem), a nieudane przy opróżnianiu wracają na początek kolejki
  zamiast na koniec — FIFO przestało się odwracać przy zerwanym łączu.
- **Wypełnianie haseł przy niezgodnej domenie** nie oddaje już hasła: proces
  główny odpowiada odmową z flagą, a strona pokazuje ostrzeżenie. Wcześniej
  hasło szło do strony razem z flagą, a decyzję podejmował agent w stronie.
- **Dok konsoli ustępuje panelowi AI** (kończy się na jego krawędzi), Escape
  zamyka też menu kartowe tworzone dynamicznie, a bufory podglądu sieci
  i treści mieszanej zwalniają się przy zamknięciu karty.
- **Wąskie okno:** trzy progi `@media` oddają kolejno przycisk strony
  startowej, zrzut i notatnik, a na końcu podział i tarczę; szerokość panelu
  zostaje stała, bo proces główny odcina od obszaru karty tę samą liczbę.
- **Historia:** zapis odłożony (1,5 s) i atomowy przez `.tmp` + `rename`,
  z natychmiastowym domknięciem przed zamknięciem programu i przed zmianą konta.

### Foldery zakładek

Wpis zakładki ma pole `folder` — jeden poziom grupowania, bo pasek pokazuje
folder jako **jeden przycisk rozwijający swoje wpisy**, a drzewa i tak nie da
się sensownie zmieścić w wierszu. Import z Chrome/Firefox/Edge czyta nagłówki
`<H3>` i odtwarza z nich foldery (wcześniej cała struktura ginęła w płaskiej
liście), a eksport zapisuje je z powrotem w tym samym formacie. Strona
`lynx://zakładki` grupuje wpisy nagłówkami folderów, pozwala przenieść wpis,
zmienić nazwę folderu (pusta rozwiązuje folder) oraz **poprawić adres** —
zakładka z nieaktualnym URL-em nie wymaga już usunięcia i dodania od nowa.

### Strona jako odsyłacz

`Ctrl+Shift+C` (menu **Edycja → Kopiuj stronę jako odsyłacz**) i pozycja w menu
karty kładą w schowku `[tytuł](adres)` — postać gotową do wklejenia w piśmie
i w notatce. Nawiasy kwadratowe w tytule zamieniają się na odstęp, żeby nie
rozbijały składni; strona bez tytułu daje sam adres w obu miejscach.

### Menu podręczne powłoki

Prawy przycisk w pasku adresu i polach panelu daje wytnij/kopiuj/wklej,
„Wklej i przejdź" oraz szybkie wejścia (nowa karta, odśwież, konsola,
ustawienia). Wcześniej menu podręczne miały wyłącznie strony, a w powłoce
prawy przycisk nie robił nic.

Menu mają też elementy powłoki, w których operator go szuka odruchowo: wiersz
podglądu sieci (adres, polecenie `curl` z nagłówkami żądania bez `Cookie`
i `Authorization`, filtr po hoście, otwarcie żądania w karcie), wpis paska
zakładek (nowa karta, widok dzielony, kopiowanie adresu, menedżer, usunięcie)
oraz puste miejsce paska zakładek (dodanie bieżącej strony, menedżer, ukrycie
paska) — wszystkie przez jedno `pokazMenuKontekstowe`.

### Pionowy pasek kart

Ustawienie **Karty → pasek kart jako kolumna z lewej** (`kartyPionowo`)
przenosi wiersz kart do kolumny 240 px. Powłoka przestawia się atrybutem
`data-karty` na `<html>`, a proces główny wycina obszar widoku karty o tę samą
stałą (`SZEROKOSC_KART_PIONOWO`) i nie liczy już wiersza kart do wysokości
paska górnego — obie liczby muszą pozostać zgodne, tak samo jak wysokości
wierszy w `WYSOKOSCI`.

### Ostatnio zamknięte na stronie startowej

Kosz powłoki (25 kart, `Ctrl+Shift+T`) ma teraz widok: strona startowa czyta
`karty.spisKosza(8)` i pokazuje sekcję **Ostatnio zamknięte**. Kliknięcie kafla
otwiera kartę przez `karty.przywrocZKosza(url)` — wpis znika z kosza, więc ta
sama strona nie zostaje w nim jako duch. Bez zamkniętych kart sekcja się nie
pokazuje.

### Kalendarz na pulpicie

Kafel kalendarza czyta własne źródło JSON konta (`zrodloKalendarza`) tą samą
drogą co skrzynka: proces główny pobiera (`pulpit.kalendarz`, nagłówek
`Authorization` z pliku `poczta-token`, gdy jest), a strona dostaje gotowe,
przycięte wydarzenia. Wydarzenie z adresem `http(s)` otwiera się kliknięciem;
puste źródło chowa kafel.

### Zgłoszenie końca pobierania

Ukończony plik zgłasza się raz (zbiór `zgloszonePobrania` w powłoce) jako
pytanie z trzema wejściami: **Otwórz**, **Katalog**, **Zamknij**. Wcześniej
jedynym śladem końca pobierania było zgaśnięcie odznaki przy ikonie.

### Spis nawigacji pod strzałkami

Prawy przycisk na strzałce wstecz albo w przód otwiera spis ostatnich pozycji
nawigacji bieżącej karty (do dwunastu w każdą stronę, `karty.historiaNawigacji`).
Wybór skacze wprost pod wskazany wpis (`navigationHistory.goToIndex`), więc
cofnięcie o pięć stron to jeden ruch, a nie pięć kliknięć.

### Widok dzielony

Druga karta obok aktywnej (`Ctrl+Alt+S`). Układ przełącza `Ctrl+Alt+D` albo
prawy przycisk na ikonie podziału: **pion** (obok siebie) i **poziom** (jeden
nad drugim). Proporcja pierwszego widoku mieści się w 0.2–0.8, a zamiana stron
przestawia karty miejscami bez zamykania podziału.

Karta **upuszczona na uchwyt** staje się drugą stroną widoku — przy włączonym
podziale podmienia stronę obok, przy wyłączonym włącza go z tą kartą
(`karty.js:ustawStroneDzielona`, osobna droga od przełącznika, żeby
upuszczenie nie zdejmowało podziału).

Między widokami zostaje sześciopikselowa szczelina — jedyne miejsce obszaru
treści, gdzie widać powłokę — a w niej leży uchwyt `#uchwyt-podzialu`.
Ciągnięcie myszą zmienia proporcję: kursor natychmiast wchodzi nad widok karty,
gdzie powłoka nie dostaje już zdarzeń, więc na czas ciągnięcia położenie czyta
proces główny (`screen.getCursorScreenPoint()` co 30 ms), a koniec zgłasza
powłoka albo `input-event` typu `mouseUp` z dowolnego widoku. Uchwyt przyjmuje
też fokus: strzałki przesuwają proporcję co 0,05.

### Witryny jako aplikacje

`aplikacje.js` trzyma listę w `aplikacje.json` i otwiera każdą pozycję
w osobnym `BrowserWindow` bez paska kart: strona firmowa zachowuje się jak
program. Okno ma skróty nawigacji (`Alt+←/→`, `Ctrl+R`, `F12`) i menu
podręczne strony, a odsyłacz poza domenę aplikacji idzie do przeglądarki
systemowej — okno aplikacji nie zamienia się w drugą przeglądarkę bez paska
adresu. Instalacja: menu Lynx „Zainstaluj stronę jako aplikację" albo
`lynx://aplikacje`.

### Tryb czytnika

`czytnik.js` wykonuje w kontekście strony skrypt wybierający najgęstszy tekstowo
kontener (`article` > `main` > najlepszy `div` wg liczby akapitów), usuwa
nawigację, skrypty i stopki, i zwraca bloki z zachowanymi nagłówkami. **Bez
biblioteki i bez połączenia z siecią.** Ten sam wyciąg zasila narzędzia panelu AI.

Wygląd czytnika — **rozmiar pisma, krój** (bezszeryfowy albo szeryfowy)
i **szerokość kolumny** — zostaje między artykułami: strona zapisuje go
w ustawieniach (`czytnikSkala`, `czytnikKroj`, `czytnikSzerokosc`), bo długie
czytanie to kwestia wygody oczu, a nie gustu na jeden artykuł.

## 4. Prywatność i bezpieczeństwo

### Podstawy

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` we
**wszystkich** widokach. Strony z internetu nie dostają żadnego API —
`preload-karta.js` eksponuje most tylko gdy `location.protocol === 'lynx:'`.
`setWindowOpenHandler` globalnie kieruje `window.open` do nowej karty i nigdy
nie otwiera nowego okna.

### Tarcza prywatności (`blokada.js`)

Filtr `session.webRequest.onBeforeRequest` odcina żądania do znanych domen
śledzących i reklamowych (dopasowanie po sufiksie domeny, lista wbudowana +
własne wpisy Operatora). **Żądanie pierwszej strony nigdy nie jest blokowane** —
inaczej wpisanie adresu z listy uniemożliwiłoby wejście na nią wprost i nie
dałoby się tego cofnąć. Licznik per witryna zasila odznakę na pasku i stronę
`lynx://tarcza`. Tarczę można wyłączyć na pojedynczej witrynie.

Świadome ograniczenie: to blokada po nazwie domeny, nie pełny silnik reguł
EasyList. Odcina najczęstsze moduły śledzące i **domyślnie** nie wymaga
pobierania niczego z sieci.

**Subskrypcja listy (opcjonalna).** Lista wbudowana starzeje się razem
z wydaniem, więc Operator może podać w `lynx://tarcza` adres http(s) listy
domen. Rozbiór rozpoznaje trzy formaty w jednym pliku: hosts
(`0.0.0.0 domena`), goły spis po jednej domenie w wierszu i reguły Adblocka
`||domena^`; komentarze `#` i `!`, `localhost` oraz wpisy niebędące nazwą domeny
są pomijane, a jedno źródło wnosi najwyżej 200 000 domen. Pobranie zastępuje
**tylko** poprzednie pobranie — lista wbudowana i domeny własne zostają;
`tarcza.json` trzyma adres, domeny i czas pobrania, a strona pokazuje wszystkie
trzy. Usunięcie subskrypcji zostawia sam stan wyjściowy. Źródło bez ani jednej
rozpoznanej domeny jest odrzucane z komunikatem, żeby błędny adres nie wyglądał
jak pusta, ale skuteczna lista.

**Bilans trwały.** Licznik zablokowanych żądań per witryna zostaje w pamięci
procesu (jest chwilowy), ale sumaryczny dorobek tarczy — liczba żądań, data
pierwszego i dziesięć najczęstszych domen — leży w `tarcza.json` i przeżywa
restart; zapis jest odłożony o 30 s, bo blokowanych żądań bywa kilkaset na
minutę i żadne z nich nie ma prawa dotykać dysku (audyt 16.09.2026).

### Uprawnienia stron (`uprawnienia.js`)

Kamera, mikrofon, położenie, powiadomienia, schowek, pełny ekran, udostępnianie
ekranu. **Zasada domyślna to odmowa.** Zgoda zapada per pochodzenie, w
powiadomieniu powłoki, i jest utrwalana. Menedżer `lynx://uprawnienia` pozwala
zmienić albo cofnąć każdą decyzję; wyczyszczenie danych witryny zdejmuje jej zgody.

### Karty prywatne

Osobna sesja `lynx-prywatna` trzymana w pamięci: własne ciasteczka, brak wpisu
w historii, brak zapisu w przestrzeniach roboczych. Karta oznaczona przerywanym
paskiem u góry.

### Menedżer haseł

Przechowywanie bez zmian względem 0.1.0: `safeStorage` (DPAPI / Keychain /
Secret Service), **odmowa zapisu bez szyfrowania** (nigdy plaintext), domena
wyprowadzana z **rzeczywistego URL ramki** w procesie głównym, autouzupełnianie
wyłącznie dla dokładnie tej samej domeny.

**Zmiana 0.2.0 — gdzie pada pytanie o zapis.** Do 0.1.0 propozycję zapisu
pokazywał baner wstrzykiwany w stronę; ginął razem z nawigacją po zalogowaniu,
więc na praktycznie każdym formularzu był nie do kliknięcia. Teraz strona po
wysłaniu formularza **odkłada** dane logowania w procesie głównym (jedno miejsce,
termin 3 minut, jednorazowe), a pytanie pokazuje **powłoka** — ona nawigację
przeżywa. Bez zgody nic nie jest zapisywane, a po decyzji odłożony wpis przepada.

### Certyfikaty

Każdy `certificate-error` jest domyślnie blokowany, karta trafia na
`lynx://ostrzezenie-cert`. Wyjątek per host dodaje się świadomie; host jest
walidowany wyrażeniem `^[a-z0-9.-]+$`.

### Treść mieszana (`mieszana-tresc.js`)

Kłódka wyprowadzała stan z samego schematu adresu, więc strona podana po https,
która dociągała skrypt albo obrazek po http, pokazywała się jako **bezpieczna**.

Moduł obserwuje `session.webRequest.onResponseStarted` dla adresów `http://*/*`
i zapisuje hosty zasobów per karta. Zdarzenie `onBeforeRequest` należy do tarczy
prywatności, a Electron trzyma po jednym nasłuchu na zdarzenie sesji — stąd
osobne zdarzenie, nie wspólny filtr. Dokument główny po http jest pomijany: to
zwykła strona nieszyfrowana, którą kłódka i tak oznacza po schemacie.

Rozróżniamy dwa rodzaje, bo znaczą co innego:

| Rodzaj | Zasoby | Stan kłódki |
|---|---|---|
| **aktywna** | `script`, `stylesheet`, `xhr`, `subFrame` | `niebezpieczna` |
| **bierna** | obrazy, czcionki, media | `ostrzezenie` |

Treść aktywna daje napastnikowi kontrolę nad dokumentem, więc zrównujemy ją
z brakiem szyfrowania. Bierna zdradza ruch i obniża wiarygodność strony, ale
dokumentu nie przejmuje. Zapis karty czyszczony jest przy `did-navigate`, żeby
ostrzeżenie nie przeszło na następną stronę. Panel kłódki wymienia hosty z nazwy
(`strona:mieszana-tresc`), więc ostrzeżenie da się sprawdzić.

**Kolejność ocen: najcięższy stan pierwszy.** Treść aktywna daje
`niebezpieczna` **przed** sprawdzeniem wyjątku certyfikatu. Odwrotna kolejność
maskowała ją: host z ręcznym wyjątkiem kończył ocenę na `ostrzezenie`, choć
wczytywał skrypty po http. Wyszło to dopiero na żywej próbie, nie w teście
jednostkowym — atrapa nie miała wyjątku certyfikatu.

**Zasięg wskaźnika jest z założenia wąski.** Karty pracują na domyślnych
ustawieniach Chromium (`webSecurity: true`, `allowRunningInsecureContent: false`),
a te blokują treść aktywną z **zdalnych** źródeł, zanim żądanie dojdzie do
obserwatora. Moduł jest więc **drugą linią**, obejmującą to, co przez tę blokadę
przechodzi — nie podstawowym mechanizmem obrony.

**Co zostało sprawdzone.** Test jednostkowy na atrapie sesji
(`app/test/mieszana-tresc.test.js`, 11 sprawdzeń) oraz **żywa próba**: lokalny
serwer https z certyfikatem własnoręcznym, dociągający obraz i skrypt po http.
Moduł zapisał oba hosty, a kłódka przeszła w `niebezpieczna`. Zastrzeżenie:
`http://127.0.0.1` jest dla Chromium źródłem godnym zaufania, więc próba
potwierdza **działanie obserwatora i kolejność ocen**, a nie zachowanie wobec
zdalnej treści mieszanej, którą przeglądarka odcina wcześniej.

**Zasób z pamięci podręcznej nie jest rejestrowany.** Przy powtórnym wejściu na
tę samą stronę skrypt wczytany z cache nie wywołał `onResponseStarted` i tor
nie odnotował treści aktywnej. Wskaźnik mówi więc o tym, co pobrano w tym
wejściu; po twardym odświeżeniu obraz jest pełny.

### Materiał mTLS nie jedzie w pakiecie

Katalog `app/tls/` jest **wyłączony z instalatora**. Wcześniej `extraResources`
wnosiło go do AppImage i do instalatora NSIS, przez co klucz prywatny klienta
(`klient-lynx.klucz`) trafiał na każdą stację — w pakiecie z prawami `0644`,
czyli czytelny dla każdego konta. Kto miał instalator, miał klucz.

Materiał wskazuje się teraz per stacja, w kolejności: zmienne
`LYNX_RDZEN_TLS_CA`, `LYNX_RDZEN_TLS_CERT`, `LYNX_RDZEN_TLS_KLUCZ`, następnie
ustawienia `rdzenTlsCa`, `rdzenTlsCert`, `rdzenTlsKlucz`, na końcu katalog
`tls/` obok aplikacji. Brak materiału nie jest błędem — `materialTls()` zwraca
wtedy `null`, a rdzeń AI i tak pracuje po `ws://` na łączu WireGuard; kanał
`wss://` włącza wyłącznie jawny adres w ustawieniach.

## 5. Warstwa wizualna

### Jeden język wizualny

Powłoka i **wszystkie 20 stron wewnętrznych** korzystają z tokenów `--dn-*`
(`ui/tokens.css`). Poza tym plikiem **nie ma w interfejsie
ani jednego literału barwy** — 118 literałów ze starszych stron zostało
zamienionych na tokeny. Dzięki temu motyw jasny i ciemny działają wszędzie.

Strony wewnętrzne dociągają wspólny arkusz `ui/strony/wspolny.css` przez
biały wykaz zasobów w `protokol.js` (`/wspolny.css`, `/tokens.css`) — nie
powielają stylów.

### Motyw

Ustawienie `motyw`: ciemny, jasny albo zgodny z systemem. Powłoka ustawia
`data-theme` na dokumencie, a proces główny `nativeTheme.themeSource`, dzięki
czemu strony wewnętrzne (reagujące na `prefers-color-scheme`) idą w parze
z powłoką.

### Warstwy nakładania

Jedna drabina w `styl.css`: panel AI 60, warstwy podręczne 70, paleta poleceń 80,
powiadomienia 90. Bez tego panel czatu potrafi przykryć powiadomienie.

### Kontrast i dostępność

Powłoka trzyma próg **WCAG 2.1 AA** (4,5 dla tekstu zwykłego, 3,0 dla dużego).
Pilnuje tego `app/test/audyt-kontrastu.py` — mierzy barwy wyliczone w działającej
przeglądarce, w obu motywach, i kończy się kodem 1, gdy cokolwiek spadnie poniżej
progu.

Strony wewnętrzne pilnuje `app/test/audyt-kontrastu-stron.py` — bada **każdy
węzeł niosący własny tekst** na wszystkich 20 stronach, w obu motywach. Węzły
bez własnego tekstu pomija, inaczej ten sam napis byłby liczony tyle razy, ile
ma nad sobą pojemników.

**Audyt puszczać na profilu z danymi, nie na świeżym.** Na pustym profilu bada
około 880 węzłów, na profilu po przeglądzie powłoki — około 1420. Różnicę
stanowią elementy, które powstają dopiero przy danych: odznaki przy zrzutach,
wpisy historii, kafle zakładek. Jedna z usterek (odznaka informacyjna, 4,31 na
`--dn-info-dk`) ujawniła się wyłącznie w tym drugim biegu.

Pułapki, które audyty wyłapały i które warto znać przy dobieraniu barw:

* **Złoty akcent jest jasny w obu motywach.** Token `--dn-tekst-inv` jest biały
  w motywie jasnym, więc tekst na akcencie dawał 2,40. Na złocie tekst musi być
  ciemny zawsze — stąd `--dn-granat-900` w `.przycisk-ai.aktywny`, `.odznaka`
  i `#wroc` na stronie ostrzeżenia certyfikatu.
* **Dymek operatora ma własne, ciemne tło marki**, którego nie ma na liście teł
  przewidzianych dla `--dn-tekst-3` (ten token jest AA na `powierzchni`, `tle`
  i `powierzchni-2`). Znacznik czasu bierze więc kolor dymka i tylko go przygasza.
* **`--dn-akcent` to barwa wypełnienia, nie tekstu.** Sześć stron wewnętrznych
  używało jej jako koloru napisu; w motywie jasnym dawało to 2,40. Od tego jest
  osobny token `--dn-akcent-txt` (złoto-700 na jasnym, złoto-300 na ciemnym) —
  17 miejsc poprawionych.
* **Granat marki ciemnieje i jaśnieje razem z motywem.** `button.glowny` na
  stronach miał `--dn-tekst`, czyli w motywie jasnym ciemny napis na ciemnym
  granacie: 1,27. Powłoka miała to rozwiązane, `wspolny.css` nie.
* **Najciemniejsze złoto też ma granicę.** `--dn-akcent-txt` na
  `powierzchni-2` daje 4,31 przy progu 4,5, więc ścieżki i polecenia w blokach
  `code` biorą zwykły kolor tekstu — to treść do czytania, nie akcent.

Panel AI jest opisany dla czytnika ekranu: `role="tablist"` na przełączniku kont,
`role="tab"` z `aria-selected` na każdym torze, `aria-label` na ikonach paska.
Formanty wyłączone audyt pomija — WCAG 1.4.3 ich nie obejmuje.

Przełącznik kont chodzi z klawiatury wzorcem `tablist`: strzałki przechodzą
między torami (z zawinięciem), **Home** i **End** skaczą na skraj, a w kolejności
**Tab** stoi wyłącznie tor wybrany (*roving tabindex*). Bez tego Tab przechodził
przez cztery zakładki, zanim dotarł do wątku rozmowy.

### Polszczyzna interfejsu

Tekst widoczny dla Operatora ma **pełną diakrytykę**; identyfikatory, klasy CSS
i kody błędów zostają bez ogonków (`blad` jako klasa i kod, `Błąd:` już jako
komunikat). Rozróżnienie sprawdza się porównaniem ze słownikiem form używanych
w samym interfejsie: słowo zapisane gdzie indziej z diakrytyką, a w widocznym
tekście bez niej, jest błędem; słowo występujące wyłącznie bez ogonków (nazwa
zmiennej) nie. Badany jest tekst HTML, atrybuty `title`, `aria-label`
i `placeholder` oraz napisy w skryptach zawierające spację — pojedyncze słowo
bez spacji to zwykle identyfikator, nie zdanie.

### Odpowiedź modelu prosto do notatnika

Pod każdą odpowiedzią panelu AI stoją dwa przyciski: **Kopiuj** (tekst z wpisu,
nie z DOM — sformatowany węzeł gubi znaki końca linii) i **Do notatek**, który
zakłada notatkę z etykietą `ai`, adresem bieżącej strony i znacznikiem czasu
w tytule. Bez tego odpowiedź zostawała wyłącznie w wątku panelu i ginęła przy
„Nowej rozmowie".

### Podpowiedzi omniboksu znają otwarte karty

Do podpowiedzi (strony `lynx://`, zakładki, historia, skrót wyszukiwarki)
doszły **otwarte karty**: wpis rodzaju `karta` niesie adres `karta:<id>`,
a powłoka rozpoznaje ten kształt i **przełącza** na istniejącą kartę zamiast
otwierać ten sam adres drugi raz. Karty prywatne nie trafiają do podpowiedzi,
tak samo jak nie trafiają do historii.

### Widok dzielony z klawiatury

`Ctrl+Alt+S` włącza i wyłącza podział, `Ctrl+Alt+U` przełącza układ (obok
siebie / jeden nad drugim), `Ctrl+Alt+Z` zamienia strony miejscami. Te same
działania są w menu Lynx i w palecie poleceń; wcześniej układ i zamiana miały
wyłącznie drogę przez menu.

### Pytania o decyzję nie znikają

Warstwa powiadomień trzyma maksymalnie cztery komunikaty i najstarszy wypada,
gdy przychodzi piąty. Pytania wymagające rozstrzygnięcia — zgoda na uprawnienie
strony i propozycja zapisu hasła — dostają `data-trwale="1"`, nie liczą się do
tego limitu i nie mają wyłącznika czasowego: zostają, dopóki człowiek nie
kliknie jednej z odpowiedzi. Wcześniej cztery kolejne zwykłe powiadomienia
wypychały nierozstrzygnięte pytanie z ekranu i decyzja przepadała po cichu
(audyt 16.09.2026). Węzeł pytania ma `role="alertdialog"` z etykietą z treści,
a fokus wchodzi na przycisk główny — ale tylko wtedy, gdy człowiek nie pisze
właśnie w polu tekstowym. `window.lynxPowloka` udostępnia te same dwie funkcje
(`pytanie`, `powiadom`) przeglądowi maszynowemu.

### Pierścień fokusu paska adresu

Samo `#pole-adresu` ma `outline: none`, więc cały wskaźnik fokusu niesie
`#omnibox:focus-within`: obramowanie akcentem, cień i **dodatkowo** `outline`
2 px, a przy `forced-colors: active` obrys w barwie `Highlight`. Bez tego
wskaźnik ginął przy wymuszonych barwach systemowych.

### Rozszerzenia da się użyć, nie tylko włączyć

`rozszerzenia.js` czyta z manifestu przycisk akcji (`action`, `browser_action`,
`page_action` — tytuł, ikona, `default_popup`) oraz stronę opcji i podaje je
w `lista()`. `adresStrony(sciezka, rodzaj)` składa z tego adres
`chrome-extension://<id>/<plik>`, a `rozsz:otworz` otwiera go w karcie. Powłoka
rysuje po jednym przycisku na pasku narzędzi w `#akcje-rozszerzen` dla każdego
załadowanego rozszerzenia z oknem akcji. Wcześniej rozszerzenie dawało się
wyłącznie włączyć i wyłączyć (audyt 16.09.2026).

**Instalacja z archiwum.** Obok „Załaduj rozpakowane…" strona ma „Zainstaluj
z archiwum (.zip, .crx)". CRX to nagłówek `Cr24` (wersja 2 i 3) przed zwykłym
ZIP-em — `zainstalujZPliku()` odcina nagłówek, rozpakowuje archiwum systemowym
`unzip` do katalogu tymczasowego, schodzi do jedynego podkatalogu, jeśli
`manifest.json` nie leży w korzeniu, i przekazuje wynik do
`zaladujRozpakowane()`. Brak `unzip` w systemie kończy się komunikatem
z instrukcją, nie milczeniem; katalog tymczasowy jest sprzątany zawsze.

## 6. Strony wewnętrzne

**Schowek dla stron wewnętrznych.** `kopiujTekst` jest we wspólnym minimum
mostu: listy (historia, zakładki, pobierania) kopiują adres przez proces
główny, bo `navigator.clipboard` na `lynx://` skończyłby się pytaniem
o uprawnienie, a domyślną odpowiedzią na nie jest odmowa.

**Most jest zawężany per strona.** `preload-karta.js` trzyma spis `ZAKRESY`:
nazwa strony → lista metod, które ta strona faktycznie wywołuje, plus wspólne
minimum (`nawiguj`, `nowaKarta`, `systemWersje`). Wcześniej wszystkie strony
`lynx://` widziały cały most — w tym menedżer haseł i zapis ustawień — więc
błąd na dowolnej z nich sięgał całości (audyt 16.09.2026). Strona nieznana
z nazwy dostaje samo minimum.

Biała lista w `protokol.js`; strony z internetu nie mają do nich dostępu.
CSP: `default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
script-src 'unsafe-inline'; font-src 'self'` — **zero połączeń wychodzących**.

| Adres | Zawartość |
|---|---|
| `lynx://historia` | historia z wyszukiwaniem; wiersze w kolejności Tab (`role="link"`), Enter/Ctrl+Enter/Ctrl+klik/środkowy przycisk otwierają w nowej karcie, Delete usuwa wpis z paskiem „Przywróć" (12 s), czyszczenie tylko po potwierdzeniu w oknie dialogowym, notka gdy lista obcięta do 1000 wpisów |
| `lynx://start` | nazwa produktu, wyszukiwarka, zegar, kafle zakładek, najczęstszych i listy do przeczytania |
| `lynx://czytnik` | tryb czytnika: skalowanie tekstu, zapis do notatek i listy |
| `lynx://notatki` | notatnik z etykietami + lista do przeczytania |
| `lynx://przestrzenie` | przestrzenie robocze |
| `lynx://zrzuty` | zrzuty ekranu i wydruki PDF; filtr po tytule i adresie |
| `lynx://tarcza` | tarcza prywatności: liczby, własne domeny, wyjątki |
| `lynx://uprawnienia` | decyzje uprawnień per witryna |
| `lynx://dane-witryn` | spis witryn trzymających ciasteczka i magazyny, usuwanie per witryna |
| `lynx://zadania` | menedżer zadań: pamięć i procesor każdej karty i procesu pomocniczego |
| `lynx://aplikacje` | witryny zainstalowane jako aplikacje: dodanie, uruchomienie w osobnym oknie, usunięcie |
| `lynx://konta` | konta użytkownika: zakładanie, przełączanie, barwa akcentu, wstążka narzędzi, układ pulpitu |
| `lynx://danaco` | usługi Grupy Danaco z bieżącą dostępnością (Hub, LEX, Mail, witryna, rdzenie AI i Pilota) |
| `lynx://ai` | stan rdzenia Danaco AI i czterech torów: zajętość, liczba biegów, model, wyczerpany limit konta, ostatni błąd (podgląd, bez wydawania poleceń) |
| `lynx://historia` `lynx://zakladki` `lynx://pobierania` | rdzeń przeglądania; historia czyści się zakresem czasu, zakładki wymieniają się z Chrome/Firefox/Edge; pobranie z karty prywatnej jest widoczne w trakcie i opisane jako „karta prywatna (bez wpisu w historii)"; lista pobrań ma filtr po nazwie i adresie |
| `lynx://hasla` `lynx://rozszerzenia` `lynx://certyfikaty` | menedżery; strona rozszerzeń daje „Otwórz panel" (okno akcji z manifestu) i „Opcje" (`options_ui.page`/`options_page`) |
| `lynx://ustawienia` | ustawienia w sześciu sekcjach ze spisem bocznym |
| `lynx://skroty` | pełen wykaz skrótów klawiszowych |
| `lynx://informacje` | o programie, wersje, prywatność |
| `lynx://ostrzezenie-cert` | ostrzeżenie certyfikatu |

## 7. Struktura katalogów

```
/srv/projects/danaco-lynx/environments/production/current/apps/lynx/browser/
├── app/
│   ├── main.js  karty.js  protokol.js  certyfikaty.js  rozszerzenia.js
│   ├── hasla.js  historia.js  zakladki.js  pobierania.js  ustawienia.js
│   ├── magazyn.js  grupy.js  przestrzenie.js  notatki.js  zrzuty.js
│   ├── blokada.js  uprawnienia.js  czytnik.js  dane-witryn.js  zadania.js
│   ├── zakladki-pliki.js  favikony.js  dane.js  menu-strony.js  dziennik.js
│   ├── ai-rdzen.js            klient rdzenia Danaco AI (cztery tory)
│   ├── eadmin-rdzen.js        klient danaco-eadmin-core (ścieżka odniesienia)
│   ├── preload.js  preload-karta.js
│   ├── ui/
│   │   ├── index.html  interfejs.js  styl.css  tokens.css
│   │   ├── moduly/     panel-ai.js  paleta.js  tekst-odpowiedzi.js
│   │   │               powiadomienia.js
│   │   └── strony/     20 stron lynx:// + wspolny.css
│   ├── test/           rdzen.test.js  hasla.test.js  rozszerzenia.test.js
│   │                   pobierania.test.js  zakladki-pliki.test.js
│   ├── mieszana-tresc.js      wykrywanie zasobów http na stronie https
│   ├── tls/            materiał mTLS — POZA pakietem, patrz § 4
│   └── rozszerzenia/   wtyczki firmowe (extraResources)
├── dokumentacja/
└── wydania/

/srv/projects/danaco-lynx/environments/production/current/services/lynx/ai/          rdzeń modułu AI (osobna usługa, patrz CZYTAJ.md)
```

## 8. Testy

| Plik | Zakres | Wymaga |
|---|---|---|
| `app/test/rdzen.test.js` | 44 sprawdzenia: magazyn, ustawienia, grupy, przestrzenie, notatki, tarcza (atrapa sesji), uprawnienia (atrapa handlerów), kolejka klienta AI | sam Node |
| `app/test/hasla.test.js` | 7 sprawdzeń: szyfrowanie, CRUD, generator, dopasowanie domen, odmowa zapisu bez szyfrowania | atrapa Electrona |
| `app/test/zakladki-pliki.test.js` | 6 sprawdzeń: import z pliku Chrome (zagnieżdżenia, encje, odrzucenie `ftp:`), brak duplikatów przy powtórce, eksport i obieg w drugą stronę, czytelny błąd dla obcego pliku | sam Node |
| `app/test/pobierania.test.js` | 12 sprawdzeń: automatyczna ścieżka zapisu, katalog wskazany w ustawieniach, powrót do katalogu systemowego przy ścieżce spoza dysku, brak ścieżki przy pytaniu o miejsce zapisu, stan `przerwane`, dane wznowienia mimo braku `done`, obie drogi wznowienia, anulowanie ręczne kontra zamknięcie programu, pobranie z karty prywatnej bez śladu w historii | atrapy `DownloadItem` i sesji |
| `app/test/mieszana-tresc.test.js` | 11 sprawdzeń: filtr nasłuchu, dokument główny po http pomijany, treść bierna i aktywna, pierwszeństwo aktywnej, brak duplikatów hostów, rozdział kart, czyszczenie przy nawigacji, zdarzenie bez karty, adres nie do rozebrania | atrapa sesji |
| `app/test/karty.test.js` | 8 sprawdzeń menedżera kart na atrapie `WebContentsView`: kolejność paska i przypinanie, kosz, układ podziału (proporcja, poziomy, zamiana), panel narzędzi dzielący obszar, zamykanie duplikatów adresu (bez kart przypiętych i prywatnych), bufor konsoli w obu kształtach zdarzenia, blokada wiersza poleceń na `lynx://`, odtworzenie sesji i przełączenie kontekstu | atrapa Electrona |
| `app/test/rozszerzenia.test.js` | 6 sprawdzeń: skanowanie, trwałość stanu, kopiowanie, usuwanie, instalacja z archiwum `.zip` i `.crx` | atrapa Electrona |
| `ai/smoke_test.py` | 13 sprawdzeń protokołu, w tym cztery biegi równolegle i odpowiedź na `stop` | Python 3 |
| `app/test/przeglad-powloki.py` | 52 sprawdzenia w **działającej** przeglądarce: karty, przypinanie, powiększenie per witryna i skrótem Ctrl+=, podział, omnibox, zakładki, notatki, przestrzenie, grupy, tarcza, czytnik, znajdowanie, zrzuty, usypianie, kosz, karta prywatna, bieg w torze w tle, dane witryn, menedżer zadań, uprawnienia | przeglądarka z `--remote-debugging-port=9222` |
| `app/test/historia.test.js` | 9 sprawdzeń zapisu historii do CSV: nagłówek po średniku, BOM, podwojony cudzysłów, wiersze CRLF, filtr frazy, czas w ISO 8601, zakres dat od i do oraz odsiew błędnie wpisanej daty | sam Node |
| `app/test/dane.test.js` | 6 sprawdzeń przenosin profilu: eksport liczy konta, plik niesie personalizację, w pliku nie ma ciągu `token`, import melduje konta, wnosi personalizację i nie mnoży kont przy powtórce | sam Node |
| `app/test/pulpit.test.js` | 10 sprawdzeń składania danych widżetów bez sieci (atrapa `electron.net`): prognoza godzinowa od najbliższej godziny, pominięcie pozycji bez liczby, limit czterech godzin, opis kodu pogody, odsiew adresu wiadomości spoza `http(s)`, limit pięciu wiadomości, a dla kalendarza: zastępnik pustego tytułu, odsiew adresu i limit pięciu wydarzeń | sam Node |
| `app/test/siec.test.js` | 4 sprawdzenia: liczba nagłówków, przycięcie wartości, sklejenie listy, brak nagłówków | sam Node |
| `app/test/pisownia.test.js` | 5 sprawdzeń języków słownika: domyślnie polski, `pl+en` daje oba, `en` daje `en-US`, wyłączona pisownia nie podaje żadnego języka, wartość spoza spisu nie rusza ustawienia | sam Node |
| `app/test/notatki.test.js` | 8 sprawdzeń zapisu notatki do pliku `.md`: nagłówek z tytułem, wiersz źródła i etykiet, nietknięta treść, brak pustego wiersza źródła, nieznane id bez dokumentu, nazwa pliku bez znaków diakrytycznych, nazwa zastępcza i przycięcie | sam Node |
| `app/test/menu-strony.test.js` | 15 sprawdzeń menu podręcznego strony na atrapie Electrona: brak pozycji odsyłacza bez odsyłacza, zakładka i lista do przeczytania przy odsyłaczu, `copyImage` przy obrazie, tytuł z treści odsyłacza, meldunek o powtórce, adres w tytule przy odsyłaczu bez treści, tłumaczenie z trybem `tlumacz`, cytat z odsyłaczem do źródła, podpowiedzi pisowni na górze menu, limit pięciu podpowiedzi, meldunek o ich braku, brak tych pozycji bez błędu i dopisanie słowa do słownika sesji | sam Node |
| `app/test/przeglad-narzedzi.py` | 99 sprawdzeń: dok konsoli, wiersz poleceń i błędy wyrażeń, podgląd sieci, DevTools, układ i proporcja widoku dzielonego, instalacja i uruchomienie aplikacji witryny, bilans tarczy i subskrypcja listy, konta i barwy elementów, kolejność zakładek, wyszukiwarki własne, podpowiedzi omniboksu z otwartymi kartami, zapis strony na dysk, token rdzenia AI bez sekretu w pakiecie, klawiatura i cofnięcie na stronie historii, trwałość pytań o decyzję, komplet kafli pulpitu, znacznik powiększenia jako przycisk powrotu do 100%, zamykanie duplikatów kart | przeglądarka z portem CDP |
| `app/test/kafle-pulpitu.py` | 9 sprawdzeń własnych kafli pulpitu: sekcja zawsze widoczna, dodanie z formularza, dopisanie `https://`, zapis w personalizacji konta, zmiana kolejności przeciąganiem, zdjęcie kafla | przegladarka z portem CDP |
| `app/test/zgloszenie-pobrania.py` | 6 sprawdzeń zgłoszenia końca pobierania: nasłuch listy, wejścia mostu w plik i katalog, treść zgłoszenia z trzema wejściami, trwałość do rozstrzygnięcia, zamknięcie po wyborze | przeglądarka z portem CDP |
| `app/test/rozmowa-do-notatki.py` | 6 sprawdzeń zapisu rozmowy Danaco AI do notatnika: przycisk w nagłówku panelu, pusta rozmowa bez notatki, nowa notatka z obiema wypowiedziami, etykieta `danaco-ai`, meldunek w panelu | przeglądarka z portem CDP |
| `app/test/zwijanie-grup.py` | 7 sprawdzeń zwijania grupy kart: założenie grupy, żetonik w pasku z liczbą kart, krótszy pasek, rozwinięcie kliknięciem, trwałość stanu w rejestrze grup | przeglądarka z portem CDP |
| `app/test/podpowiedzi-omniboksu.py` | 5 sprawdzeń podpowiedzi: notatka i jej adres, lista do przeczytania, brak trafień zostawia samo szukanie, górna granica spisu | przeglądarka z portem CDP |
| `app/test/kosz-na-starcie.py` | 6 sprawdzeń sekcji „Ostatnio zamknięte” na stronie startowej: kosz po zamknięciu karty, obecność sekcji, wpisy z adresem, otwarcie karty kliknięciem | przeglądarka z portem CDP |
| `app/test/szukanie-ustawien.py` | 6 sprawdzeń szukania w ustawieniach: pole na stronie, odsianie sekcji po frazie, meldunek z liczbą trafień, wygaszony odsyłacz spisu, komunikat o braku trafień, powrót po wyczyszczeniu | przeglądarka z portem CDP |
| `app/test/pasek-zakladek.py` | 5 sprawdzeń przeciągania zakładek na pasku: identyfikator przy wpisie, `draggable`, zmiana kolejności po upuszczeniu, brak zgubionego wpisu, odsiew obcej treści | przeglądarka z portem CDP |
| `app/test/odsylacz-strony.py` | 5 sprawdzeń kopiowania strony jako `[tytuł](adres)`: pozycja w menu karty, meldunek, złożenie odsyłacza, nawiasy kwadratowe w tytule, brak tytułu | przeglądarka z portem CDP |
| `app/test/siec-menu.py` | 5 sprawdzeń menu podręcznego wiersza podglądu sieci: cztery pozycje, kopiowanie `curl`, filtr po hoście, otwarcie żądania w nowej karcie | przeglądarka z portem CDP |
| `app/test/menu-zakladek.py` | 6 sprawdzeń menu paska zakładek: pięć pozycji wpisu, kopiowanie adresu, osobne menu pustego miejsca, dodanie bieżącej strony, ukrycie paska | jw. |
| `app/test/spis-nawigacji.py` | 6 sprawdzeń spisu nawigacji pod prawym przyciskiem strzałek: wpisy wstecz i w przód, menu z pozycjami, skok o kilka stron, odsiew indeksu spoza zakresu | przeglądarka z portem CDP |
| `app/test/kalendarz-pulpitu.py` | 5 sprawdzeń kafla kalendarza na własnym źródle JSON (lokalny serwer w teście): licznik wydarzeń, tytuł, wejście w wydarzenie, odsiew adresu spoza `http(s)`, miejsce obok godziny | przeglądarka z portem CDP |
| `app/test/kafel-notatnika.py` | 4 sprawdzenia kafla notatnika na pulpicie: kafel jest widoczny, wymienia notatkę próby, liczy notatki i pokazuje najwyżej pięć | przeglądarka z portem CDP |
| `app/test/spis-kart-odsylacze.py` | 7 sprawdzeń spisu otwartych kart jako listy Markdown: każdy wiersz punktem listy, sklejone białe znaki w tytule, pominięta karta prywatna i karta bez adresu, adres zamiast pustego tytułu, pusty spis | przeglądarka z portem CDP |
| `app/test/paleta-przestrzeni.py` | 3 sprawdzenia przestrzeni w palecie poleceń: paleta się otwiera, wymienia zapisaną przestrzeń i melduje otwarte karty po przełączeniu | przeglądarka z portem CDP |
| `app/test/menedzer-zadan.py` | 4 sprawdzenia menedżera zadań: karty w liście procesów, przycisk przejścia i zamknięcia w wierszu karty, zamknięcie zdejmuje kartę z paska | przeglądarka z portem CDP |
| `app/test/spis-powiekszen.py` | 5 sprawdzeń spisu zapamiętanych powiększeń: witryna trafia do spisu, wartość w procentach, zdjęcie usuwa wpis, pusty spis mówi o 100%, magazyn faktycznie pusty | przeglądarka z portem CDP |
| `app/test/czytnik-wyglad.py` | 7 sprawdzeń wyglądu trybu czytnika: start bez szeryfów, przełączenie kroju i szerokości kolumny, odwrócona etykieta przycisku, zapis w ustawieniach i trwałość po przeładowaniu | przeglądarka z portem CDP |
| `app/test/zakres-historii.py` | 6 sprawdzeń zakresu dat na stronie historii: oba wpisy próby na liście, pole „od" odcina starszy, pole „do" odcina nowszy, a data spoza formatu nie chowa historii | przeglądarka z portem CDP |
| `app/test/pasek-kart.py` | 5 sprawdzeń paska kart: kółko myszy przechodzi na poprzednią i następną kartę, zamknięcie kart na lewo zostawia wskazaną, a wywołane na pierwszej karcie niczego nie rusza | przeglądarka z portem CDP |
| `app/test/czytnik-pdf.py` | 4 sprawdzenia czytnika PDF: plik otwiera się w karcie, czytnik ma własny cel debugowania, typ dokumentu to `application/pdf`, plik nie trafia do pobrań | przeglądarka z portem CDP |
| `app/test/otwarcie-pliku.py` | 7 sprawdzeń otwierania pliku z dysku: plik trafia do karty jako `file://`, karta dochodzi do paska, tytuł pochodzi z pliku, a nieistniejąca ścieżka, katalog i pusta ścieżka są odrzucane | przeglądarka z portem CDP |
| `app/test/poczta-pulpitu.py` | 9 sprawdzeń podglądu skrzynki na własnym źródle JSON (lokalny serwer w teście): licznik nieprzeczytanych, nagłówki wiadomości, wejście w wiadomość, odsiew adresu spoza `http(s)`, wyróżnienie nieprzeczytanej, przycisk odświeżenia, ponowne odpytanie źródła i brak mnożenia nagłówków | przeglądarka z portem CDP |
| `app/test/uchwyt-podzialu.py` | 11 sprawdzeń uchwytu widoku dzielonego: szczelina i jej szerokość, wędrówka uchwytu za proporcją, układ poziomy, obsługa klawiatury, start przeciągania, zniknięcie po zdjęciu podziału | jw. |
| `app/test/przeglad-stron.py` | 21 stron `lynx://`: tytuł, brak wyjątku, rozwiązane tokeny, most, treść | jw. |
| `app/test/audyt-konsoli.py` | seria działań w interfejsie, zbiera błędy i ostrzeżenia konsoli powłoki | jw. |
| `app/test/audyt-konsoli-stron.py` | to samo dla każdej z 21 stron `lynx://` | jw. |
| `app/test/sprawdz-drzewo.sh` | to samo dla **drzewa źródeł** (Electron z katalogu `app`, własny HOME pod Xvfb): `npm test`, wszystkie przeglądy funkcji i audyty, dodatkowo `przeglad-powloki.py`; do pracy nad zmianą, zanim powstanie pakiet | drzewo źródeł |
| `app/test/sprawdz-pakiet.sh` | sprawdzenie **zbudowanego** pakietu jednym poleceniem: AppImage pod Xvfb z własnym HOME, deb bez `resources/tls`, `przeglad-narzedzi.py` 99/0, `uchwyt-podzialu.py` 11/0, `kafle-pulpitu.py` 9/0, `poczta-pulpitu.py` 9/0, `kalendarz-pulpitu.py` 5/0, `spis-nawigacji.py` 6/0, `siec-menu.py` 5/0, `menu-zakladek.py` 6/0, `zgloszenie-pobrania.py` 6/0, `odsylacz-strony.py` 5/0, `pasek-zakladek.py` 5/0, `szukanie-ustawien.py` 6/0, `kosz-na-starcie.py` 6/0, `podpowiedzi-omniboksu.py` 5/0, `zwijanie-grup.py` 7/0, `rozmowa-do-notatki.py` 6/0, `otwarcie-pliku.py` 7/0, `czytnik-pdf.py` 4/0, `pasek-kart.py` 5/0, `zakres-historii.py` 6/0, `czytnik-wyglad.py` 7/0, `spis-powiekszen.py` 5/0, `menedzer-zadan.py` 4/0, `paleta-przestrzeni.py` 3/0, `spis-kart-odsylacze.py` 7/0, `kafel-notatnika.py` 4/0, `przeglad-stron.py` 23/23, audyt stanów pustych 23 stron, audyt szerokości 23 stron i powłoki, audyt reguł fokusu powłoki i stron, audyt konsoli 23 stron, zamknięcie przez CDP `Browser.close` | AppImage z `wydania/` |
| `app/test/audyt-fokusu-stron.py` | to samo dla 23 stron `lynx://` — 196 formantów; reguła pisana samą pseudoklasą (`:focus-visible { … }` we `wspolny.css`) obejmuje wszystko | przeglądarka z portem CDP |
| `app/test/audyt-fokusu-powloki.py` | każdy widoczny formant powłoki w trzech stanach: czy pasuje do jakiejkolwiek reguły `:focus` w arkuszach (programowy `focus()` nie włącza w Chromium `:focus-visible`, więc audyt czyta reguły, a nie wygląd) | przeglądarka z portem CDP |
| `app/test/audyt-szerokosci-powloki.py` | powłoka zwężona do 700 px w pięciu stanach (pasek, gęstość zwarta, kolumna kart, panel Danaco AI, dok konsoli): czy nic nie wychodzi poza obszar okna | przeglądarka z portem CDP |
| `app/test/audyt-szerokosci-stron.py` | każda z 23 stron `lynx://` przy widoku zwężonym do 620 px: czy strona nie wymusza poziomego paska przewijania (elementy z własnym `overflow-x` pominięte); raport wskazuje winne węzły | przeglądarka z portem CDP |
| `app/test/audyt-pustych-stron.py` | każda z 23 stron `lynx://` na świeżym profilu: czy po sekundzie nie wisi na napisie „Wczytywanie…" i czy ma widoczną treść (próg 40 znaków) — stan pusty ma mówić, że danych nie ma | przeglądarka z portem CDP |
| `app/test/audyt-pamieci.py` | procesy i RSS przed otwarciem kart, po otwarciu i po zamknięciu | jw. |
| `app/test/audyt-kontrastu.py` | 36 pomiarów kontrastu w obu motywach wobec progu WCAG 2.1 AA; składa tło przez wszystkie warstwy, uwzględnia `opacity`, pomija formanty wyłączone | jw. |
| `app/test/audyt-kontrastu-stron.py` | każdy węzeł z własnym tekstem na 21 stronach `lynx://`, w obu motywach — około 880 pomiarów na świeżym profilu, 1420 na profilu z danymi | jw. |
| `app/test/audyt-dostepnosci-powloki.py` | dostępność **samej powłoki** w ośmiu stanach (pasek, panel Danaco AI, dok konsoli, menu główne, panel kłódki, menu karty, pasek kart jako kolumna, wyszukiwarka kart): nazwa dostępna, kolejność Tab z wyjątkiem wzorca `tablist` (roving tabindex), elementy klikalne bez roli, obrazy bez `alt`, powtórzone identyfikatory | przeglądarka z portem CDP |
| `app/test/audyt-dostepnosci-stron.py` | formanty 21 stron `lynx://`: nazwa dostępna, obecność w kolejności Tab, elementy klikalne bez roli i bez fokusu, obrazy bez `alt`, powtórzone identyfikatory; port CDP z `LYNX_PORT` | jw. |

`npm test` uruchamia wszystkie testy nieinteraktywne: rdzeń, hasła, rozszerzenia,
pobierania, zakładki z pliku, treść mieszaną, **menedżer kart** i łącznik —
razem 89 sprawdzeń. Menedżer kart i proces główny nie miały dotąd żadnego testu
(audyt 16.09.2026); atrapa `WebContentsView` pozwala sprawdzić układ obszaru
i logikę kart bez GUI.

**Dyscyplina kodu.** Całe drzewo `app/` i `ai/` przechodzi walidator
projektu (`style_guard.py`) **czysto: zero blokujących, zero ostrzeżeń**.

Po drodze wyszły dwa fałszywe trafienia warte zapamiętania. Walidator szuka
początku komentarza blokowego bez rozróżniania literałów, więc ciąg ukośnika
i gwiazdki wewnątrz napisu (ścieżka `app/rozszerzenia`, wzorzec hosta w teście
rozszerzeń) otwierał mu „komentarz" ciągnący się do końca pliku — stąd
doniesienia o komentarzach na 1350 i 3348 znaków oraz o 76-procentowym udziale
komentarzy. Rozwiązane po naszej stronie: takie wzorce składamy z części albo
zapisujemy bez gwiazdki. Walidatora nie zmienialiśmy.

Komunikaty procesu głównego idą przez `app/dziennik.js` — jeden format, poziom
sterowany zmienną `LYNX_POZIOM_DZIENNIKA` (`cisza`, `blad`, `ostrzezenie`,
`informacja`; domyślnie `ostrzezenie`). W kodzie produkcyjnym nie ma `console.*`
ani piktogramów: znaki formantów niesie arkusz stylu, a stan — klasa elementu.

**Pomiary z 16.09.2026** (danaco-system, Xvfb). Konsola powłoki po serii działań
oraz konsola każdej z 20 stron wewnętrznych: **zero błędów i ostrzeżeń**.
Pamięć: start 6 procesów i 664 MB, po otwarciu 12 kart 18 procesów i 1921 MB,
po ich zamknięciu 6 procesów i 712 MB — zasoby wracają do rzędu stanu
wyjściowego, karty niczego nie zostawiają. Rząd wielkości ~100 MB na kartę to
koszt osobnego renderera Chromium; po to jest usypianie kart bezczynnych.
Poprzedni pomiar (04.09.2026) dawał 7 / 808 MB, 19 / 2066 MB i 6 / 719 MB —
wartości tego samego rzędu.

Weryfikacja z pełnego łańcucha (16.09.2026, Electron 41.10.7, Xvfb + CDP): start bez błędów,
połączenie z rdzeniem, cztery tory w panelu, przegląd powłoki 51/51, przegląd
stron 20/20, audyty kontrastu 36 i 1420 pomiarów bez usterki. Bieg modelu
sprawdzony na torze z wolnym limitem; tor `core` ma w tym tygodniu wyczerpany
limit subskrypcji (reset 21.09.2026) i rdzeń zgłasza to jako `limit_konta`.

### Podniesienie Electrona: 37 → 41

Linia 37 miała otwarte zgłoszenie bezpieczeństwa bez poprawki w tej samej linii.
Podniesienie przebiegło dwoma krokami, bo **40.x ma własne, osobne zgłoszenie**
(`GHSA-9f4c-93c8-jc8g`, obejście `allow-popups` w ramce w piaskownicy, zakres
`40.0.0-alpha.2 – 41.10.2`). Dopiero **41.10.7** daje `npm audit` bez ani jednej
podatności. `npm` podpowiadał skok na 44.4.1; wybraliśmy najmniejszy, który
zamyka zgłoszenie, żeby ograniczyć zakres zmian do oceny.

Powierzchnia API, na której stoi powłoka — `BaseWindow`, `WebContentsView`,
`session.extensions`, `webRequest` — przeszła bez zmian w kodzie. Nie trzeba
było poprawić ani jednej linii.

**Pomyłka warta zapamiętania:** przy pierwszym przebiegu przegląd powłoki dał
50/51 na sprawdzeniu „bieg w tle kończy się i czeka na powrót". Wyglądało to na
regresję strumienia AI po podniesieniu. Rozstrzygnięcie wymagało rozdzielenia
warstw: rdzeń odpytany wprost odpowiedział w 2,9 s, a panel w przeglądarce
dostał odpowiedź w 1,9 s i wyrysował ją w wątku. Sprawdzenie ma okno 30 s i
bywa ciasne, gdy bieg modelu trafi na wolniejszą chwilę. Powtórny przebieg:
51/51. Zanim uzna się taki wynik za regresję wydania, trzeba odpytać rdzeń
z pominięciem powłoki.

### Sesja przeżywa twardą awarię

Sprawdzone 17.09.2026 na czterech kartach: `Browser.crash` przez protokół
debugowania (proces główny ginie bez zamknięcia okien), a po ponownym starcie
na tym samym profilu wszystkie karty wracają w tej samej kolejności. Działa to
dzięki temu, że stan sesji jest zapisywany przy każdej zmianie kart, a nie
dopiero przy zamknięciu programu.

## 9. Pułapki potwierdzone w praktyce

**Budowa pakietów mieści się w `/tmp`, a `/tmp` to tmpfs 3,8 GB.** `fpm` (deb)
i NSIS rozpakowują się do katalogu tymczasowego; przy kilku uruchomionych
instancjach testowych (każda trzyma rozpakowany AppImage) miejsce się kończy
i budowa pada na `ENOSPC` w środku pakowania, a uruchomienie AppImage kończy
się cicho — proces wstaje, ale port debugowania nie odpowiada. Lekarstwo:
`TMPDIR` na dysku (`/var/tmp` albo katalog w projekcie) dla budowy i dla
`--appimage-extract-and-run`.

**`shell.openPath` nie wraca na serwerze bez pulpitu.** Przyciski „Otwórz plik"
(pobierania) i „Otwórz zrzut" (zrzuty) wołają `shell.openPath`, który pod Xvfb
uruchamia `xdg-open` i **nie rozwiązuje obietnicy**, bo nie ma domyślnej
aplikacji. Na stacji Operatora to działa; przy pomiarach na serwerze nie należy
tego brać za zawieszenie przeglądarki — powłoka i strona odpowiadają dalej.
Ścieżka „pliku nie ma" wraca `false` od razu (sprawdzone).

Rzeczy, które wyglądały na działające, a nie działały. Każda kosztowała osobną
diagnozę — zapisane, żeby nie kosztowały drugi raz.

**Znajdowanie na stronie i `findNext: false`.** Pierwsze szukanie frazy musi iść
**bez** pola `findNext`; dopiero przejścia między trafieniami z `findNext: true`.
Przy jawnym `findNext: false` Chromium dosyła dla tego samego żądania drugą ramkę
`found-in-page` z zerem trafień — licznik gasł natychmiast po znalezieniu i pasek
zawsze pokazywał `0/0`. Ramkę wygaszającą odróżnia się po `requestId`: prawdziwe
„brak trafień" przychodzi jako pierwsza ramka żądania.

**Pobieranie bez `setSavePath`.** Bez jawnej ścieżki Electron otwiera systemowe
okno zapisu, a pozycja wisi w stanie „w toku" i plik nigdy nie trafia na dysk.
Zapisujemy do katalogu pobrań bez pytania, z rozwiązywaniem kolizji nazw.
Na stacjach bez skonfigurowanych katalogów użytkownika `app.getPath('downloads')`
zwraca sam katalog domowy — stąd zabezpieczenie w `pobierania.js`.

**Nasłuch `did-finish-load` na powłoce nie może być jednorazowy.** Przy `once`
przeładowanie powłoki (ręczne albo po awarii renderera) zostawiało pusty pasek
kart, bo stan jest wysyłany tylko przy zmianie.

**Podnoszenie widoku przez ponowne `addChildView`.** Kolejność dzieci ustala się
przy tworzeniu karty (powłoka pierwsza, karty po niej), więc podnoszenie jest
zbędne; ponowne dodawanie już dołączonego widoku odtwarza jego kontener po
stronie Chromium.

**Automatyczne podnoszenie `ws://` do `wss://`.** Klient rdzenia AI robił to na
podstawie samej obecności materiału mTLS. Usługa `danaco-lynx-ai` nasłuchuje po
`ws://` na łączu WireGuard, więc połączenie w ogóle nie wstawało, a panel nie
miał skąd wziąć przełącznika kont. Kanał `wss://` włącza wyłącznie jawny adres.

**Model bez roli zachowuje się jak agent kodu.** Bez `system-lynx.md` na pytanie
o produkt uruchamiał `Bash` i przeszukiwał katalog roboczy zamiast odpowiedzieć.

**Wyczerpany limit konta to zwykła treść odpowiedzi**, nie błąd procesu —
bez rozpoznania komunikat rozliczeniowy trafiał w miejsce wyniku analizy.
Usunięcie go z wątku nie może zależeć od węzła DOM: bieg prowadzony w torze
niewidocznym węzła nie ma, więc wpis zostawał i wracał przy przełączeniu.
Z tego samego powodu przegląd powłoki wybiera do biegu tor oznaczony jako
gotowy, zamiast zakładać, że konkretne konto odpowie.

**Favikony a polityka powłoki.** Powłoka ma `img-src 'self' data:` i zero
połączeń wychodzących, więc adres ikony podany przez stronę był przez Chromium
odrzucany: **żadna karta nie pokazywała favikony**, a konsola zbierała po
kilkadziesiąt błędów CSP na sesję. Ikonę pobiera teraz proces główny
(`favikony.js`, `net.fetch`, limit 200 kB i 5 s, pamięć na 300 hostów) i podaje
powłoce jako `data:` URI — polityka zostaje nietknięta.

**Chromium kasuje plik częściowy przerwanego pobrania.** Przy zerwaniu połączenia
i przy zamknięciu programu `getReceivedBytes()` wraca do zera, a plik z dysku
znika — mimo że serwer podaje `ETag` i `Accept-Ranges`, `getETag()` i
`getLastModifiedTime()` są puste, więc Chromium uznaje przerwanie za
niewznawialne. Stąd trzy decyzje w `pobierania.js`: dane do wznowienia zapisujemy
przy pierwszym `updated` z powodem `interrupted` (zdarzenie `done` bywa, że nie
przychodzi wcale), zapisu z zerowym przesunięciem nie nadpisujemy sensownym
poprzednim, a `wznow()` po restarcie sięga po `createInterruptedDownload` tylko
gdy plik częściowy naprawdę leży na dysku — inaczej pobiera od nowa pod tę samą
ścieżkę. Zamknięcie programu w trakcie pobierania Chromium zgłasza jako
`cancelled`; „anulowane" to wyłącznie to, co anulował użytkownik.

**`CmdOrCtrl+Plus` nie łapie klawisza `=`.** Akcelerator menu odpowiada
znakowi `+`, który na większości układów wymaga Shift. Operator naciskający
Ctrl i `=` — tak jak w każdej innej przeglądarce — nie dostawał nic, choć
`lynx://skroty` powiększenie obiecuje. Zmierzone: bez obsługi 100% → 100%,
z obsługą 100% → 110%. Klawisz `=` z Ctrl jest łapany w `before-input-event`,
obok Alt+strzałek, z tego samego powodu.

**Alt+strzałki to skrót przeglądarki, nie strony.** Electron nie zna ich sam
z siebie, a `Menu` z akceleratorem `Alt+Left` przechwyciłby też strzałkę wewnątrz
pola tekstowego. Strona `lynx://skroty` obiecywała Alt+←, Alt+→ i Alt+Home,
a nie działał żaden z nich. Obsługa siedzi w `before-input-event` każdej karty,
przed przekazaniem klawisza do dokumentu.

**Baner wstrzykiwany w stronę nie przeżywa nawigacji.** Propozycja zapisu hasła
padała po wysłaniu formularza, czyli tuż przed przeładowaniem — użytkownik nie
miał kiedy jej kliknąć. Pytania, które dotyczą czynności kończącej się nawigacją,
muszą padać w powłoce.

**Prywatność karty rozstrzyga karta, która nawigowała**, nie karta aktywna.
Karta w tle potrafi nawigować sama (przekierowanie, odświeżenie).

**Selektor identyfikatora wygrywa z każdą klasą stanu.** Kłódka miała zapas
`#klodka::before { content: '?' }` obok reguł `.klodka-bezpieczna::before`
i pozostałych. Swoistość identyfikatora jest wyższa niż klasy, więc znak zapasu
wygrywał **zawsze** — kłódka pokazywała „?" niezależnie od tego, czy połączenie
było szyfrowane. Stan i tak niesie klasa (`karty.js:_stanBezpieczenstwa`), więc
zapas był zbędny. Mylące było to, że podpowiedź kłódki opisywała stan
prawidłowo: błąd siedział wyłącznie w warstwie znaku.

**Dopasowanie tekstu musi znosić brak polskich znaków.** Operator pisze „skroty",
a wpis nazywa się „Skróty klawiszowe"; bez normalizacji wyszukiwarki nie
znajdowały niczego z diakrytyką.

## 10. Co świadomie zostało poza zakresem

- **Synchronizacja między urządzeniami.** Dane zostają na komputerze.
- **Pełny silnik reguł filtrów** (EasyList) — patrz uzasadnienie w § 4.
- **`chrome.identity`, `chrome.gcm`, sync i polityki korporacyjne** w MV3 —
  Electron ich nie implementuje (sprawdzone na linii 41).
- **Klucz licencyjny `electron-chrome-extensions`** — nie jest wykupiony i nie
  jest potrzebny, ale **warstwa `chrome.*` z tej biblioteki DZIAŁA**, na opcji
  **GPL-3.0** (`rozszerzenia.js`, pole `license`, nadpisywalne zmienną
  `LYNX_ECE_LICENSE`). Strona `lynx://rozszerzenia` melduje to wprost:
  „Silnik: session.extensions (natywny Electron) • warstwa
  electron-chrome-extensions: aktywna". Tor natywny jest podstawowy, warstwa
  `chrome.*` go uzupełnia.

  **Warunek brzegowy z decyzji Operatora** (`DECYZJA-LICENCJA-ECE.md`,
  30.07.2026): obowiązki GPL-3.0 powstają przy **rozpowszechnianiu poza
  holding**. Dopóki Lynx jest narzędziem wewnętrznym, obowiązku publikacji
  źródeł nie ma. Gdyby miał trafić do klientów, partnerów albo publicznie —
  decyzję licencyjną trzeba otworzyć na nowo. Pakiety na
  `hub.danaco-core.pl/wydania/` stoją za `basic_auth` i są przeznaczone dla
  stacji holdingu, więc mieszczą się w tym warunku.
- **Szczegóły certyfikatu po kliknięciu kłódki** (wystawca, termin ważności,
  łańcuch zaufania). Panel kłódki podaje dziś adres, powiększenie, liczbę
  zablokowanych żądań i hosty treści mieszanej. Odczyt samego certyfikatu
  wymaga protokołu debugowania Chromium (`Security.getSecurityState`), który
  w tym produkcie zajmuje moduł zrzutów — wejście w to drugim kanałem groziłoby
  konfliktem o debugger, a zysk jest mały wobec blokady wszystkich błędnych
  certyfikatów u źródła (§ 4).

- **Rdzeń AI rozgłasza ramki do wszystkich podłączonych klientów**
  (`serwer.py`, `_rozglos`). Tak zaprojektowano wspólny kokpit czterech torów:
  każdy klient widzi ten sam strumień. Skutek uboczny: druga sesja podłączona
  tym samym tokenem czyta odpowiedzi cudzych poleceń. Zawężenie strumienia do
  klienta, który zlecił bieg (przy zachowaniu ramek `start`/`stan` dla
  wszystkich), zmienia zachowanie usługi wspólnej dla Lynxa i Huba, więc czeka
  na decyzję Operatora, nie na kolejny commit.
- **Pakiety wydań nie są podpisane** (brak certyfikatu kodu dla Windows
  i klucza do AppImage). Dystrybucja idzie za `basic_auth` na
  `hub.danaco-core.pl/wydania/`; podpisywanie wymaga zakupu certyfikatu —
  decyzja Operatora.

*Danaco Core CRS v0.2.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
