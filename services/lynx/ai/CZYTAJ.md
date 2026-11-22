---
name: danaco-lynx-ai-czytaj
description: >-
  Rdzeń modułu AI przeglądarki Danaco Lynx — cztery równoległe sesje Claude Code CLI,
  po jednej na konto subskrypcyjne. Protokół WebSocket, konfiguracja, uruchomienie,
  rozgraniczenie wobec danaco-eadmin-core.
product: Danaco Core CRS
version: v0.1.0
date: 16.09.2026
mark: Danaco Core CRS
---
<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->

# danaco-lynx-ai — rdzeń modułu AI przeglądarki

Usługa na serwerze **danaco-kvm-gra2**. Utrzymuje **cztery równoległe, długożyjące
sesje Claude Code CLI** — po jednej na konto subskrypcyjne (**tor**) — i wystawia
**WebSocket API** dla przeglądarki Danaco Lynx.

## 1. Po co osobna usługa

`danaco-eadmin-core` (port 8790) trzyma **jedną wspólną** sesję e-Administratora
dla wszystkich klientów: Lynx, Danaco Mail i aplikacji mobilnej. To jest jego
zadanie i tak ma zostać — model M1 „jeden e-Administrator wszędzie".

Moduł AI przeglądarki potrzebuje czegoś innego: **wielu kont naraz**, żeby
Operator mógł prowadzić cztery niezależne wątki i żeby wyczerpanie limitu na
jednym koncie nie zatrzymywało pozostałych. Stąd osobna usługa na porcie 8791.

Warstwa ramek biegu jest w obu protokołach zgodna, więc powłoka Lynx obsługuje
jeden i drugi rdzeń.

## 2. Tory i konta

| Tor | Etykieta | Katalog profilu (`CLAUDE_CONFIG_DIR`) |
|---|---|---|
| `core` | Core | `~/.claude` (HOME usługi: `/danaco-server/danaco-projects/danaco-pilot/environments/production/data/home`) |
| `group` | Group | `/danaco-server/danaco-projects/danaco-pilot/environments/production/data/claude-profiles/eadmin-group` |
| `eadmin` | E-Admin | `/danaco-server/danaco-projects/danaco-pilot/environments/production/data/claude-profiles/eadmin` |
| `compl` | Com.pl | `/danaco-server/danaco-projects/danaco-pilot/environments/production/data/claude-profiles/eadmin-dnacompl` |

To **te same katalogi profili, na których pracuje Danaco Hub** (`aplikacja/_subskrypcje.py`).
Lynx nie kopiuje poświadczeń i nie wymaga osobnego logowania.

Rejestr można rozszerzyć bez zmiany kodu — plik `konfiguracja/tory.json`:

```json
[{"id": "nowy", "etykieta": "Nowy", "katalog": "/sciezka/do/profilu"}]
```

Wpis o istniejącym `id` nadpisuje pola toru wbudowanego; nowy `id` dokłada tor.

**Poświadczeń usługa nie czyta.** Sprawdza istnienie plików i odczytuje adres
e-mail konta, żeby Operator wiedział, którym torem pracuje. Token nie trafia
do logów, do powitania ani do żadnej ramki protokołu.

## 3. Protokół WebSocket

Klient → rdzeń:

| Ramka | Znaczenie |
|---|---|
| `{"typ":"uwierzytelnij","token":"…","klient":"danaco-lynx"}` | uzgodnienie; token można też podać w URL (`?token=`) |
| `{"typ":"konta"}` | opis czterech torów (z polami `limit_wyczerpany` i `zajety`) |
| `{"typ":"polecenie","tor":"core","tekst":"…","kontekst":{…}}` | zlecenie biegu |
| `{"typ":"stop","tor":"core"}` | przerwanie bieżącego biegu toru; odpowiedź `{"typ":"stop","przyjeto":…}` mówi tylko, czy żądanie przyjęto — właściwy koniec przychodzi ramką `blad` z kodem `przerwany` |
| `{"typ":"stan"}` / `{"typ":"stan","tor":"core"}` | stan wszystkich torów albo jednego |
| `{"typ":"historia","tor":"core"}` | historia rozmowy toru |
| `{"typ":"nowa_rozmowa","tor":"core"}` | zamknięcie sesji i wyczyszczenie historii |
| `{"typ":"zdrowie"}`, `{"typ":"ping"}` | kontrola żywotności |

Rdzeń → klient: `powitanie`, `konta`, `przyjeto`, `start`, `delta`, `myslenie`,
`narzedzie`, `wynik`, `blad`, `stan`, `historia`, `zdrowie`, `pong`.
**Każda ramka dotycząca biegu niesie pole `tor`** — powłoka rozdziela po nim
strumienie do czterech wątków rozmowy. Zdarzenia idą do **wszystkich**
podłączonych klientów, więc drugie okno widzi ten sam strumień.

### Kontekst strony

Pole `kontekst` (`{url, tytul, tekst}`) niesie treść otwartej karty, wyciągniętą
po stronie przeglądarki (`app/czytnik.js`). Tor dokleja ją **przed** poleceniem,
w wyraźnie oznaczonym bloku, żeby model odróżniał treść strony od polecenia
Operatora. Treść strony trafia do modelu **wyłącznie** wtedy, gdy Operator użyje
narzędzia panelu albo włączy przycisk kontekstu.

## 4. Role klientów

- **`operator`** — pełny dostęp: `polecenie`, `stop`, `nowa_rozmowa`, odczyt stanu.
- **`obserwator`** — tylko odczyt: `stan`, `historia`, `konta`, `zdrowie`, `ping`.

Rejestr: `konfiguracja/klienci.json` (prawa `0600`, poza repozytorium):

```json
{"klienci": [{"nazwa": "operator-lynx", "token": "…", "rola": "operator"}]}
```

Token domyślny z `konfiguracja/token` (generowany przy pierwszym starcie)
działa jako klient `domyslny` o roli `operator`. Porównanie tokenów jest odporne
na atak czasowy (`hmac.compare_digest`).

## 5. Prompt systemowy

`konfiguracja/system-lynx.md` nadaje modelowi rolę **asystenta przeglądarki**.
Bez tego pliku tory ruszają, ale model zachowuje się jak agent kodu: przeszukuje
katalog roboczy zamiast odpowiedzieć na pytanie o stronę. Usługa wypisuje wtedy
ostrzeżenie przy starcie. Wzór pliku: `konfiguracja-wzor/system-lynx.md`.

### Konfiguracja Code CLI torów
Program Claude, model, narzędzia, tryb uprawnień, ustawienia (`--settings`) i zmienne środowiska pochodzą z miejsca Code CLI `lynx/ai` w
`danaco-config` (`danaco-code-cli command lynx/ai`), pobieranego przy każdym tworzeniu i odtwarzaniu procesu toru. Tor dokłada tylko
`--input-format stream-json`, `--system-prompt-file`, `--resume` oraz katalog konfiguracji i token swojego konta. Niedostępne miejsce
kończy bieg błędem `silnik` z przyczyną. Opcja `--model` usługi została usunięta: model wybiera miejsce.

## 6. Uruchomienie

```bash
# produkcja
python3 serwer.py --port 8791 --host 127.0.0.1 \
    --silnik claude --katalog /srv/projects/danaco-lynx/environments/production/data/ai/work

# test protokołu bez zużycia subskrypcji
python3 serwer.py --port 8795 --host 127.0.0.1 --silnik atrapa
```

Nasłuch na `0.0.0.0` jest **twardo odrzucany**. Na danaco-kvm-gra2 usługa słucha
wyłącznie na pętli lokalnej (interfejsu WireGuard 10.66.0.1 tu nie ma; sieć
prywatna serwera to danaco-vrack 10.77.0.1 — udostępnienie wymaga decyzji właściciela).

Jednostka systemd: `danaco-lynx-ai.service` (instaluje Operator albo
e-Administrator — patrz protokół wdrożenia).

## 7. Kontrola

```bash
./smoke_test.py                                    # 12 sprawdzeń na silniku atrapa
python3 -m unittest test_miejsce                   # adapter miejsca Code CLI i wiersz polecenia silnika (bez Claude)
python3 klient_test.py --port 8791 --token "$(cat konfiguracja/token)" --konta
python3 klient_test.py --port 8791 --token "…" --tor core "Odpowiedz: PONG"
```

Smoke-test sprawdza: rejestr torów w powitaniu, brak tokenów w opisie kont,
cztery biegi równolegle, oznaczenie biegu z kontekstem, błąd `nieznany_tor`,
historię i stan oraz odmowę dla roli `obserwator`.

## 8. Ograniczenia i decyzje

- **Jeden bieg naraz w torze.** Kolejne polecenia tego samego toru czekają
  (limit kolejki 20). Cztery tory pracują jednocześnie.
- **Limit czasu biegu: 30 minut.** Po przekroczeniu bieg jest przerywany,
  a sesja zamykana; następny bieg wstaje z `--resume` na zapisanym `session_id`.
- **Wyczerpanie limitu konta** przychodzi jako zwykła treść odpowiedzi.
  Rozpoznajemy je i zgłaszamy jako błąd `limit_konta`, zamiast pokazywać
  komunikat rozliczeniowy w miejscu odpowiedzi na polecenie. Stan trafia do
  opisu toru jako `limit_wyczerpany`, więc powłoka po ponownym uruchomieniu
  oznacza konto od razu, bez marnowania polecenia na sprawdzenie. Restart
  **usługi** ten stan czyści — żyje w pamięci procesu, jak historia rozmowy.
- **Rozłączenie klienta nie przerywa biegu.** Strumień jest wspólny, więc bieg
  trwa dalej i inny klient go zobaczy. Tor pozostaje zajęty aż do wyniku albo
  do limitu czasu; świadome przerwanie wymaga ramki `stop`.
- **Historia rozmowy żyje w pamięci procesu.** Restart usługi ją czyści; sama
  sesja modelu przeżywa restart dzięki `--resume`.
- **Konto bez dostępu** (cofnięty token OAuth, wyłączony w organizacji dostęp
  subskrypcji do Claude Code, brak logowania) przychodzi jako krótka treść wyniku.
  Zgłaszamy je błędem `konto_bez_dostepu`, bez wpisu do historii; stan trafia do
  opisu toru jako `konto_bez_dostepu` i znika po pierwszym udanym biegu.
- **Dziennik biegów** (`dziennik/biegi-RRRR-MM-DD.jsonl`; `dziennik` to dowiązanie do
  `/danaco-server/danaco-services/logs/danaco-lynx/production/ai-rdzen`) zapisuje metadane:
  tor, identyfikator, czas, długości. **Nigdy treści ani tokenów.**

*Danaco Core CRS v0.1.0*
*© 2025–2026 Danaco Holding Group Sp. z o.o. Wszelkie prawa zastrzeżone — Dariusz Naharnowicz*
