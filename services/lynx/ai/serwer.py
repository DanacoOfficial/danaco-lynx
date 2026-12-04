#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""danaco-lynx-ai — rdzeń modułu AI przeglądarki Danaco Lynx.

Usługa na serwerze danaco-server (dawniej danaco-system). Utrzymuje CZTERY równoległe, długożyjące
sesje Claude Code CLI — po jednej na konto subskrypcyjne (tor) — i wystawia
WebSocket API dla przeglądarki. Cztery biegi mogą iść jednocześnie; tory nie
dzielą ani kolejki, ani pamięci rozmowy, ani limitów konta.

Różnica wobec `danaco-eadmin-core`: tamten rdzeń trzyma JEDNĄ wspólną sesję
e-Administratora dla wszystkich klientów (Lynx, Mail, mobile) i taki ma być.
Ten obsługuje wiele kont naraz i jest przeznaczony dla przeglądarki. Oba
protokoły są zgodne w warstwie ramek biegu — powłoka Lynx obsługuje jeden i drugi.

Protokół (JSON w ramkach tekstowych):
  klient → rdzeń
    {"typ":"uwierzytelnij","token":"...","klient":"danaco-lynx"}
    {"typ":"konta"}
    {"typ":"polecenie","tor":"core","tekst":"...","kontekst":{"url","tytul","tekst"}}
    {"typ":"stop","tor":"core"}
    {"typ":"stan","tor":"core"}          (bez `tor` → stan wszystkich torów)
    {"typ":"historia","tor":"core"}
    {"typ":"nowa_rozmowa","tor":"core"}
    {"typ":"zdrowie"} {"typ":"ping"}
  rdzeń → klient
    powitanie / konta / przyjeto / start / delta / myslenie / narzedzie /
    wynik / blad / stan / historia / zdrowie / pong
  Każda ramka dotycząca biegu niesie pole `tor`.

Nasłuch domyślny: 127.0.0.1 (na danaco-server nie ma interfejsu WireGuard 10.66.0.1;
adres podaje się jawnie przez --host). `0.0.0.0` jest twardo odrzucane.
"""
from __future__ import annotations

import argparse
import hmac
import json
import os
import secrets
import socket
import sys
import threading
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import konta                     # noqa: E402
import ws_protokol               # noqa: E402
from dziennik import Dziennik    # noqa: E402
from tor import Tor              # noqa: E402

KORZEN = Path(__file__).resolve().parent
KATALOG_KONFIG = KORZEN / 'konfiguracja'
# Token i rejestr klientów mogą leżeć poza katalogiem aplikacji (produkcja: /etc/danaco/secrets/danaco-lynx, zmienne z jednostki).
PLIK_TOKENU = Path(os.environ.get('LYNX_AI_PLIK_TOKENU') or KATALOG_KONFIG / 'token')
PLIK_KLIENTOW = Path(os.environ.get('LYNX_AI_PLIK_KLIENTOW') or KATALOG_KONFIG / 'klienci.json')
KATALOG_DZIENNIKA = KORZEN / 'dziennik'
# Prompt systemowy asystenta przeglądarki. Bez niego model zachowuje się jak
# agent kodu (przeszukuje katalog roboczy zamiast odpowiadać na pytanie).
PLIK_PROMPTU = KATALOG_KONFIG / 'system-lynx.md'

WERSJA = '0.1'

# Role klientów: operator zleca biegi, obserwator tylko czyta stan.
ROLA_OPERATOR = 'operator'
ROLA_OBSERWATOR = 'obserwator'
TYLKO_ODCZYT = {'stan', 'historia', 'konta', 'zdrowie', 'ping'}


def wczytaj_token() -> str:
    """Zwraca token domyślny; przy pierwszym starcie generuje go (prawa 0600)."""
    KATALOG_KONFIG.mkdir(parents=True, exist_ok=True)
    if PLIK_TOKENU.is_file():
        wartosc = PLIK_TOKENU.read_text(encoding='utf-8').strip()
        if wartosc:
            return wartosc
    wartosc = secrets.token_urlsafe(32)
    PLIK_TOKENU.write_text(wartosc + '\n', encoding='utf-8')
    os.chmod(PLIK_TOKENU, 0o600)
    print(f'[rdzen-ai] wygenerowano token domyślny w {PLIK_TOKENU}', flush=True)
    return wartosc


def wczytaj_klientow() -> list:
    """Rejestr klientów z rolami. Brak pliku → tylko klient domyślny."""
    try:
        dane = json.loads(PLIK_KLIENTOW.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    pozycje = dane.get('klienci') if isinstance(dane, dict) else dane
    if not isinstance(pozycje, list):
        return []
    return [k for k in pozycje
            if isinstance(k, dict) and k.get('token') and k.get('nazwa')]


class RdzenAI:
    """Cztery tory + rejestr połączeń + rozgłaszanie zdarzeń."""

    def __init__(self, *, silnik: str, katalog_pracy: str) -> None:
        # Silnik `atrapa` (smoke-test) pisze dziennik w katalogu pracy — inaczej
        # test dopisywał fałszywe biegi do dziennika produkcji (audyt 07.10.2026).
        katalog_dziennika = (os.path.join(katalog_pracy, 'dziennik') if silnik == 'atrapa'
                             else str(KATALOG_DZIENNIKA))
        self.dziennik = Dziennik(katalog_dziennika)
        self._polaczenia: list = []
        self._blokada = threading.Lock()
        prompt = str(PLIK_PROMPTU) if PLIK_PROMPTU.is_file() else None
        if prompt is None:
            print(f'[rdzen-ai] UWAGA: brak {PLIK_PROMPTU} — tory ruszą bez roli '
                  f'asystenta przeglądarki.', flush=True)
        self.tory = {}
        for definicja in konta.definicje():
            t = Tor(definicja, self._rozglos, silnik=silnik,
                    katalog_pracy=katalog_pracy,
                    dziennik=self.dziennik, prompt_systemowy=prompt)
            t.start()
            self.tory[t.id] = t

    def opis_torow(self) -> list:
        """Opis torów z ramki `konta`, uzupełniony o stan biegowy.

        `konta.opis_torow()` czyta wyłącznie katalogi profili i nie wie nic
        o wyczerpanym limicie subskrypcji — ten żyje w obiekcie toru. Bez tego
        powłoka po restarcie pokazywała konto z wyczerpanym limitem jako gotowe
        i dowiadywała się o stanie dopiero po zmarnowanym poleceniu."""
        lista = konta.opis_torow()
        for wpis in lista:
            tor = self.tory.get(wpis['id'])
            wpis['limit_wyczerpany'] = bool(tor and tor.limit_wyczerpany)
            wpis['konto_bez_dostepu'] = bool(tor and tor.konto_bez_dostepu)
            wpis['zajety'] = bool(tor and tor.bieg_id)
        return lista

    # ── rejestr połączeń ───────────────────────────────────────────────────
    def dolacz(self, polaczenie) -> None:
        with self._blokada:
            self._polaczenia.append(polaczenie)

    def odlacz(self, polaczenie) -> None:
        with self._blokada:
            if polaczenie in self._polaczenia:
                self._polaczenia.remove(polaczenie)

    def _rozglos(self, tor_id: str, ramka: dict) -> None:
        """Wysyła ramkę do WSZYSTKICH podłączonych klientów, z polem `tor`."""
        wiadomosc = dict(ramka)
        wiadomosc['tor'] = tor_id
        with self._blokada:
            odbiorcy = list(self._polaczenia)
        for p in odbiorcy:
            try:
                p.wyslij_json(wiadomosc)
            except Exception:
                # Zerwane połączenie sprząta własny wątek obsługi.
                pass

    # ── stan ───────────────────────────────────────────────────────────────
    def stan_wszystkich(self) -> list:
        return [t.stan() for t in self.tory.values()]

    def zamknij(self) -> None:
        for t in self.tory.values():
            t.zatrzymaj()


class ObslugaKlienta(threading.Thread):
    """Jedno połączenie WebSocket: uzgodnienie, autoryzacja, routing ramek."""

    def __init__(self, sock, adres, rdzen: RdzenAI, token_domyslny: str,
                 klienci: list) -> None:
        super().__init__(daemon=True, name=f'klient-{adres[0]}:{adres[1]}')
        self.sock = sock
        self.adres = adres
        self.rdzen = rdzen
        self.token_domyslny = token_domyslny
        self.klienci = klienci
        self.polaczenie = None
        self.nazwa = None
        self.rola = None

    # ── autoryzacja ────────────────────────────────────────────────────────
    def _rozpoznaj(self, token: str):
        """Mapuje token na (nazwa, rola). Porównanie odporne na atak czasowy."""
        if not token:
            return None
        for k in self.klienci:
            if hmac.compare_digest(str(k['token']), token):
                rola = k.get('rola') if k.get('rola') in (ROLA_OPERATOR, ROLA_OBSERWATOR) \
                    else ROLA_OBSERWATOR
                return (str(k['nazwa']), rola)
        if hmac.compare_digest(self.token_domyslny, token):
            return ('domyslny', ROLA_OPERATOR)
        return None

    def run(self) -> None:
        try:
            strumien, linia, naglowki = ws_protokol.uzgodnij_serwer(self.sock)
        except Exception as blad:
            print(f'[rdzen-ai] uzgodnienie nieudane {self.adres}: {blad}', flush=True)
            try:
                self.sock.close()
            except OSError:
                pass
            return

        self.polaczenie = ws_protokol.PolaczenieWS(self.sock, strumien, maskuj=False)

        # Token może przyjść w URL uzgodnienia (?token=) albo pierwszą ramką.
        token_z_url = self._token_z_linii(linia)
        if token_z_url:
            self._uwierzytelnij(token_z_url)

        try:
            while True:
                ramka = self.polaczenie.odbierz_json()
                if ramka is None:
                    break
                self._obsluz(ramka)
        finally:
            self.rdzen.odlacz(self.polaczenie)
            self.polaczenie.zamknij()

    @staticmethod
    def _token_z_linii(linia_startowa: str):
        try:
            sciezka = linia_startowa.split(' ')[1]
        except (AttributeError, IndexError):
            return None
        if '?' not in sciezka:
            return None
        from urllib.parse import parse_qs, urlparse
        wartosci = parse_qs(urlparse(sciezka).query).get('token')
        return wartosci[0] if wartosci else None

    def _uwierzytelnij(self, token: str) -> bool:
        rozpoznany = self.rdzen and self._rozpoznaj(token)
        if not rozpoznany:
            self._wyslij({'typ': 'powitanie', 'ok': False,
                          'komunikat': 'Token odrzucony.'})
            return False
        self.nazwa, self.rola = rozpoznany
        self.rdzen.dolacz(self.polaczenie)
        self._wyslij({
            'typ': 'powitanie', 'ok': True, 'wersja': WERSJA,
            'nazwa': self.nazwa, 'rola': self.rola,
            'tory': self.rdzen.opis_torow(),
        })
        print(f'[rdzen-ai] klient {self.nazwa} ({self.rola}) z {self.adres[0]}',
              flush=True)
        return True

    # ── routing ────────────────────────────────────────────────────────────
    def _wyslij(self, ramka: dict) -> None:
        try:
            self.polaczenie.wyslij_json(ramka)
        except Exception:
            pass

    def _blad(self, kod: str, komunikat: str, tor=None) -> None:
        ramka = {'typ': 'blad', 'kod': kod, 'komunikat': komunikat}
        if tor:
            ramka['tor'] = tor
        self._wyslij(ramka)

    def _tor(self, ramka: dict):
        ident = ramka.get('tor') or 'core'
        tor = self.rdzen.tory.get(ident)
        if tor is None:
            self._blad('nieznany_tor', f'Nieznany tor: {ident}.')
            return None
        return tor

    def _obsluz(self, ramka: dict) -> None:
        typ = ramka.get('typ')

        if typ == 'uwierzytelnij':
            self._uwierzytelnij(str(ramka.get('token') or ''))
            return
        if self.rola is None:
            self._blad('brak_uwierzytelnienia', 'Najpierw ramka uwierzytelnij.')
            return
        if typ == 'ping':
            self._wyslij({'typ': 'pong'})
            return
        if self.rola != ROLA_OPERATOR and typ not in TYLKO_ODCZYT:
            self._blad('brak_uprawnien',
                       f'Rola {self.rola} nie może wykonać: {typ}.')
            return

        if typ == 'konta':
            self._wyslij({'typ': 'konta', 'tory': self.rdzen.opis_torow()})
        elif typ == 'zdrowie':
            self._wyslij({'typ': 'zdrowie', 'ok': True, 'wersja': WERSJA,
                          'tory': self.rdzen.stan_wszystkich()})
        elif typ == 'stan':
            if ramka.get('tor'):
                tor = self._tor(ramka)
                if tor:
                    self._wyslij({'typ': 'stan', **tor.stan()})
            else:
                self._wyslij({'typ': 'stan', 'tory': self.rdzen.stan_wszystkich()})
        elif typ == 'historia':
            tor = self._tor(ramka)
            if tor:
                self._wyslij({'typ': 'historia', 'tor': tor.id,
                              'pozycje': tor.historia})
        elif typ == 'nowa_rozmowa':
            tor = self._tor(ramka)
            if tor:
                tor.nowa_rozmowa()
                self._wyslij({'typ': 'stan', **tor.stan()})
        elif typ == 'stop':
            tor = self._tor(ramka)
            if tor:
                # Odpowiadamy TYLKO tym, czy przerwanie zostało przyjęte. Snapshot
                # stanu byłby mylący: tor reaguje w swoim wątku chwilę później,
                # więc pole `zajety` pokazywałoby jeszcze True. Właściwy stan
                # przychodzi zaraz potem ramką `blad` z kodem `przerwany`.
                self._wyslij({'typ': 'stop', 'tor': tor.id,
                              'przyjeto': tor.przerwij()})
        elif typ == 'polecenie':
            tor = self._tor(ramka)
            if not tor:
                return
            tekst = str(ramka.get('tekst') or '').strip()
            if not tekst:
                self._blad('puste_polecenie', 'Polecenie jest puste.', tor.id)
                return
            kontekst = ramka.get('kontekst')
            if kontekst is not None and not isinstance(kontekst, dict):
                kontekst = None
            odpowiedz = tor.zlec(tekst, self.nazwa, kontekst)
            odpowiedz['tor'] = tor.id
            self._wyslij(odpowiedz)
        else:
            self._blad('nieznany_typ', f'Nieznany typ ramki: {typ}.')


def otworz_gniazdo(host: str, port: int) -> socket.socket:
    """Otwiera gniazdo nasłuchu na jednym adresie (OSError, gdy adresu nie ma)."""
    serwer = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    serwer.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        serwer.bind((host, port))
        serwer.listen(32)
    except OSError:
        serwer.close()
        raise
    print(f'[rdzen-ai] nasłuch {host}:{port}', flush=True)
    return serwer


def nasluchuj(serwer: socket.socket, rdzen: RdzenAI, token: str, klienci: list):
    """Przyjmuje połączenia na otwartym gnieździe."""
    while True:
        sock, adres = serwer.accept()
        ObslugaKlienta(sock, adres, rdzen, token, klienci).start()


def main() -> int:
    parser = argparse.ArgumentParser(description='Rdzeń Danaco AI dla przeglądarki Lynx')
    parser.add_argument('--port', type=int, default=8791)
    parser.add_argument('--host', action='append', default=None,
                        help='adres nasłuchu (można podać wielokrotnie)')
    parser.add_argument('--silnik', choices=('claude', 'atrapa'), default='claude')
    parser.add_argument('--katalog', default='/danaco-server/danaco-projects/danaco-lynx/environments/production/data/ai/work',
                        help='katalog roboczy sesji Claude Code')
    argumenty = parser.parse_args()

    hosty = argumenty.host or ['127.0.0.1']
    if any(h in ('0.0.0.0', '::') for h in hosty):
        print('[rdzen-ai] nasłuch na 0.0.0.0 jest niedozwolony.', file=sys.stderr)
        return 2

    Path(argumenty.katalog).mkdir(parents=True, exist_ok=True)
    token = wczytaj_token()
    klienci = wczytaj_klientow()
    rdzen = RdzenAI(silnik=argumenty.silnik, katalog_pracy=argumenty.katalog)
    print(f'[rdzen-ai] wersja {WERSJA}, silnik {argumenty.silnik}, '
          f'tory: {", ".join(rdzen.tory)}', flush=True)

    # Gniazda otwieramy w wątku głównym: błąd bind() (np. brak interfejsu
    # tunelu) wcześniej ginął w wątku, a proces kończył się kodem 0, więc
    # Restart=on-failure nie podnosił usługi (audyt 07.10.2026).
    watki = []
    for host in hosty:
        try:
            gniazdo = otworz_gniazdo(host, argumenty.port)
        except OSError as blad:
            print(f'[rdzen-ai] nie mogę nasłuchiwać na {host}: {blad}', flush=True)
            continue
        w = threading.Thread(target=nasluchuj, daemon=True,
                             args=(gniazdo, rdzen, token, klienci))
        w.start()
        watki.append(w)
    if not watki:
        print('[rdzen-ai] żaden adres nasłuchu nie wystartował.', file=sys.stderr)
        rdzen.zamknij()
        return 3

    try:
        for w in watki:
            w.join()
    except KeyboardInterrupt:
        print('[rdzen-ai] zatrzymywanie...', flush=True)
        rdzen.zamknij()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
