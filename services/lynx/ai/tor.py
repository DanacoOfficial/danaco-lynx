# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Tor Danaco AI — jedna trwała sesja Claude Code CLI na jedno konto.

Każdy z czterech torów ma własny proces `claude` (własny CLAUDE_CONFIG_DIR),
własną kolejkę poleceń i własną historię rozmowy. Tory są od siebie niezależne:
cztery biegi mogą iść jednocześnie, a wyczerpanie limitu na jednym koncie nie
zatrzymuje pozostałych.

Wewnątrz JEDNEGO toru obowiązuje kolejka: jeden bieg naraz, kolejne polecenia
czekają. Zdarzenia biegu (start/delta/myślenie/narzędzie/wynik/błąd) są
rozgłaszane funkcją podaną w konstruktorze — serwer rozsyła je do klientów
z doklejonym polem `tor`.
"""
from __future__ import annotations

import json
import os
import queue
import re
import threading
import time
import uuid
from typing import Optional

import konta
import miejsce_code_cli
from silnik import BladSilnika, SilnikAtrapa, SilnikClaude, srodowisko_claude

MIEJSCE_CODE_CLI = 'lynx/ai'   # konfiguracja Code CLI torów w danaco-config

# Twarde ograniczenia toru — bieg bez końca nie może zablokować konta.
LIMIT_KOLEJKI = 20
# Ile wpisów historii trzymamy w pamięci i na dysku. Bez limitu historia toru
# rosła bez końca — przy dłuższej pracy zajmowała pamięć procesu i nic jej nie
# przycinało (audyt 16.09.2026).
LIMIT_HISTORII = 200
LIMIT_CZASU_BIEGU_S = 1800.0
# Odstęp odpytywania kolejki zdarzeń silnika; kompromis między opóźnieniem
# strumienia a obciążeniem procesora przy czterech torach naraz.
ODSTEP_ODPYTANIA_S = 0.05

# Wyczerpanie limitu konta przychodzi jako zwykła treść odpowiedzi, nie jako błąd
# procesu — bez tego rozpoznania panel pokazywałby komunikat limitu jako wynik
# analizy. Sprawdzamy tylko krótkie odpowiedzi, żeby nie łapać tekstu, który
# o limitach jedynie opowiada.
_LIMIT_KONTA = re.compile(
    r"hit your (weekly|usage) limit|rate.?limit|limit reached|resets\s+\w+day"
    r"|wyczerpa\w+ limit|przekroczono limit", re.I)
DLUGOSC_PODEJRZANEJ_ODPOWIEDZI = 300

# Konto bez dostępu (cofnięty token OAuth, wyłączony dostęp subskrypcji w organizacji,
# brak logowania) też przychodzi jako krótka treść wyniku. Bez rozpoznania panel
# pokazywał komunikat uwierzytelnienia jako odpowiedź i wpisywał go do historii
# (audyt 07.10.2026).
_KONTO_BEZ_DOSTEPU = re.compile(
    r"failed to authenticate|oauth access token has been revoked|invalid api key"
    r"|disabled claude subscription access|please run /login|not logged in"
    r"|authentication_error|api error: 40[13]", re.I)


class Tor:
    """Kolejka i cykl życia jednej sesji Claude Code dla jednego konta."""

    def __init__(self, definicja: dict, rozglos, *, silnik: str = 'claude',
                 katalog_pracy: str = '/tmp',
                 dziennik=None, prompt_systemowy: Optional[str] = None) -> None:
        self.id = definicja['id']
        self.definicja = definicja
        self.katalog_konta = definicja['katalog']
        self.katalog_pracy = katalog_pracy
        self.rodzaj_silnika = silnik
        self.prompt_systemowy = prompt_systemowy
        self._rozglos = rozglos
        self._dziennik = dziennik

        self._silnik = None
        self._kolejka: 'queue.Queue[dict]' = queue.Queue(maxsize=LIMIT_KOLEJKI)
        self._watek: Optional[threading.Thread] = None
        self._stop = threading.Event()
        self._przerwij_bieg = threading.Event()
        self._blokada = threading.Lock()

        self.sesja: Optional[str] = None
        self.model_biezacy: Optional[str] = None
        self.bieg_id: Optional[str] = None
        self.ostatni_blad: Optional[str] = None
        self.liczba_biegow = 0
        # Wyczerpanie limitu konta: ustawiane po rozpoznaniu odpowiedzi, zdejmowane
        # przy pierwszym udanym biegu. Stan pamięci procesu, nie plik.
        self.limit_wyczerpany = False
        # Konto bez dostępu: ustawiane po rozpoznaniu błędu uwierzytelnienia,
        # zdejmowane przy pierwszym udanym biegu.
        self.konto_bez_dostepu = False
        # Historia rozmowy: [{'rola','tekst','czas'}]. Trzymana w pamięci
        # i odkładana na dysk, żeby restart usługi nie kasował czterech wątków
        # rozmowy (audyt 16.09.2026).
        self.historia: list[dict] = []
        # Silnik `atrapa` (smoke-test) trzyma historię w katalogu pracy — inaczej
        # test nadpisywał historię rozmów prawdziwych kont (audyt 07.10.2026).
        if silnik == 'atrapa':
            self._plik_historii = os.path.join(katalog_pracy, f'historia-{self.id}.json')
        else:
            self._plik_historii = os.path.join(self.katalog_konta, 'historia-rozmowy.json')
        self._wczytaj_historie()

    # ── trwałość historii ──────────────────────────────────────────────────
    def _wczytaj_historie(self) -> None:
        try:
            with open(self._plik_historii, 'r', encoding='utf-8') as plik:
                dane = json.load(plik)
            if isinstance(dane, list):
                self.historia = dane[-LIMIT_HISTORII:]
        except FileNotFoundError:
            self.historia = []
        except Exception as blad:  # uszkodzony plik nie może zatrzymać toru
            if self._dziennik:
                self._dziennik.zapisz({'zdarzenie': 'historia_nieczytelna',
                                       'tor': self.id, 'blad': str(blad)})
            self.historia = []

    def _zapisz_historie(self) -> None:
        if len(self.historia) > LIMIT_HISTORII:
            self.historia = self.historia[-LIMIT_HISTORII:]
        tymczasowy = self._plik_historii + '.tmp'
        try:
            os.makedirs(os.path.dirname(self._plik_historii), exist_ok=True)
            with open(tymczasowy, 'w', encoding='utf-8') as plik:
                json.dump(self.historia, plik, ensure_ascii=False)
            os.replace(tymczasowy, self._plik_historii)
            os.chmod(self._plik_historii, 0o600)
        except Exception as blad:
            if self._dziennik:
                self._dziennik.zapisz({'zdarzenie': 'historia_niezapisana',
                                       'tor': self.id, 'blad': str(blad)})
            try:
                os.unlink(tymczasowy)
            except OSError:
                pass

    # ── cykl życia ─────────────────────────────────────────────────────────
    def start(self) -> None:
        if self._watek is not None:
            return
        self._watek = threading.Thread(target=self._petla, name=f'tor-{self.id}',
                                       daemon=True)
        self._watek.start()

    def zatrzymaj(self) -> None:
        self._stop.set()
        self._kolejka.put({'typ': 'koniec'})
        with self._blokada:
            if self._silnik is not None:
                try:
                    self._silnik.zamknij(timeout=3.0)
                except Exception:  # zamknięcie nie może wywrócić serwera
                    pass
                self._silnik = None

    # ── API dla serwera ────────────────────────────────────────────────────
    def zlec(self, tekst: str, klient: str, kontekst: Optional[dict] = None) -> dict:
        """Wstawia polecenie do kolejki toru. Zwraca ramkę `przyjeto` albo `blad`."""
        bieg = uuid.uuid4().hex[:12]
        try:
            self._kolejka.put_nowait({
                'typ': 'polecenie', 'tekst': tekst, 'klient': klient,
                'bieg': bieg, 'kontekst': kontekst or None,
            })
        except queue.Full:
            return {'typ': 'blad', 'kod': 'kolejka_pelna',
                    'komunikat': f'Kolejka toru {self.id} jest pełna '
                                 f'({LIMIT_KOLEJKI} pozycji).'}
        return {'typ': 'przyjeto', 'id_biegu': bieg,
                'w_kolejce': self._kolejka.qsize()}

    def przerwij(self) -> bool:
        """Przerywa bieżący bieg tego toru (kolejka zostaje nietknięta)."""
        if self.bieg_id is None:
            return False
        self._przerwij_bieg.set()
        return True

    def nowa_rozmowa(self) -> None:
        """Zamyka sesję i czyści historię — następny bieg zaczyna od zera."""
        with self._blokada:
            if self._silnik is not None:
                try:
                    self._silnik.zamknij(timeout=3.0)
                except Exception:
                    pass
                self._silnik = None
        self.sesja = None
        self.historia = []
        self._zapisz_historie()

    def stan(self) -> dict:
        return {
            'tor': self.id,
            'etykieta': self.definicja.get('etykieta'),
            'zajety': self.bieg_id is not None,
            'id_biegu': self.bieg_id,
            'w_kolejce': self._kolejka.qsize(),
            'sesja': self.sesja,
            'model': self.model_biezacy,
            'liczba_biegow': self.liczba_biegow,
            'limit_wyczerpany': self.limit_wyczerpany,
            'konto_bez_dostepu': self.konto_bez_dostepu,
            'ostatni_blad': self.ostatni_blad,
            'dlugosc_historii': len(self.historia),
        }

    # ── pętla robocza ──────────────────────────────────────────────────────
    def _petla(self) -> None:
        while not self._stop.is_set():
            zadanie = self._kolejka.get()
            if zadanie.get('typ') == 'koniec':
                return
            try:
                self._wykonaj(zadanie)
            except Exception as blad:  # bieg nie może ubić wątku toru
                self.bieg_id = None
                self.ostatni_blad = str(blad)
                self._rozglos(self.id, {
                    'typ': 'blad', 'kod': 'blad_toru',
                    'id_biegu': zadanie.get('bieg'),
                    'komunikat': str(blad)})

    def _zapewnij_silnik(self) -> None:
        """Uruchamia silnik albo odtwarza sesję po awarii procesu (`--resume`)."""
        with self._blokada:
            if self._silnik is not None and self._silnik.zyje:
                return
            if self.rodzaj_silnika == 'atrapa':
                self._silnik = SilnikAtrapa(self.katalog_pracy, resume=self.sesja)
            else:
                # Program, model, narzędzia i ustawienia daje miejsce Code CLI lynx/ai, pobierane przy każdym (od)tworzeniu
                # procesu; konto toru ustawia tylko katalog konfiguracji i token.
                try:
                    miejsce = miejsce_code_cli.wczytaj(MIEJSCE_CODE_CLI)
                except miejsce_code_cli.BladMiejsca as blad:
                    raise BladSilnika(str(blad)) from blad
                srodowisko = srodowisko_claude(
                    self.katalog_konta, konta.katalog_tokenu(self.katalog_konta), miejsce.zmienne_biegu())
                self._silnik = SilnikClaude(
                    self.katalog_pracy, miejsce=miejsce, resume=self.sesja,
                    system_prompt_file=self.prompt_systemowy, env=srodowisko)
            self._silnik.start()

    def _wykonaj(self, zadanie: dict) -> None:
        bieg = zadanie['bieg']
        tekst = zadanie['tekst']
        kontekst = zadanie.get('kontekst')
        self.bieg_id = bieg
        self._przerwij_bieg.clear()
        poczatek = time.time()

        # Kontekst strony dokleja się PRZED poleceniem, wyraźnie oddzielony —
        # model ma widzieć, co jest treścią strony, a co poleceniem operatora.
        pelny = tekst
        if kontekst and kontekst.get('tekst'):
            pelny = (
                '=== KONTEKST: treść strony otwartej w przeglądarce ===\n'
                f"Adres: {kontekst.get('url') or '(nieznany)'}\n"
                f"Tytuł: {kontekst.get('tytul') or '(brak)'}\n\n"
                f"{kontekst['tekst']}\n"
                '=== KONIEC KONTEKSTU ===\n\n'
                f'POLECENIE OPERATORA:\n{tekst}'
            )

        self.historia.append({'rola': 'operator', 'tekst': tekst, 'czas': time.time()})
        self._zapisz_historie()
        self._rozglos(self.id, {'typ': 'start', 'id_biegu': bieg,
                                'klient': zadanie.get('klient'),
                                'kontekst': bool(kontekst)})
        if self._dziennik:
            self._dziennik.zapisz({'zdarzenie': 'start', 'tor': self.id,
                                   'bieg': bieg, 'klient': zadanie.get('klient'),
                                   'dlugosc_polecenia': len(pelny)})

        try:
            self._zapewnij_silnik()
            self._silnik.wyslij(pelny)
        except BladSilnika as blad:
            self.bieg_id = None
            self.ostatni_blad = str(blad)
            self._rozglos(self.id, {'typ': 'blad', 'kod': 'silnik',
                                    'id_biegu': bieg, 'komunikat': str(blad)})
            return

        odpowiedz = []
        while True:
            if self._przerwij_bieg.is_set():
                self._zakoncz_przerwaniem(bieg, 'przerwany przez operatora')
                return
            if time.time() - poczatek > LIMIT_CZASU_BIEGU_S:
                self._zakoncz_przerwaniem(bieg, 'przekroczony limit czasu biegu')
                return
            try:
                typ, dane = self._silnik.kolejka.get(timeout=ODSTEP_ODPYTANIA_S)
            except queue.Empty:
                continue

            if typ == 'surowe':
                continue
            if typ == 'init':
                self.sesja = dane.get('sesja') or self.sesja
                self.model_biezacy = dane.get('model')
                self._rozglos(self.id, {'typ': 'stan', 'id_biegu': bieg,
                                        'sesja': self.sesja,
                                        'model': self.model_biezacy})
            elif typ == 'text':
                odpowiedz.append(dane.get('tekst') or '')
                self._rozglos(self.id, {'typ': 'delta', 'id_biegu': bieg,
                                        'tekst': dane.get('tekst') or ''})
            elif typ == 'myslenie':
                self._rozglos(self.id, {'typ': 'myslenie', 'id_biegu': bieg,
                                        'tekst': dane.get('tekst') or ''})
            elif typ == 'narzedzie':
                self._rozglos(self.id, {'typ': 'narzedzie', 'id_biegu': bieg,
                                        'nazwa': dane.get('nazwa')})
            elif typ == 'stderr':
                # stderr silnika bywa gadatliwy; do klientów idzie tylko sygnał błędu.
                continue
            elif typ == 'martwy':
                self.bieg_id = None
                self.ostatni_blad = f"proces silnika zakończył się (kod {dane.get('kod')})"
                self._rozglos(self.id, {
                    'typ': 'blad', 'kod': 'silnik_padl', 'id_biegu': bieg,
                    'komunikat': 'Proces silnika zakończył się. Następny bieg '
                                 'odtworzy sesję z --resume.'})
                return
            elif typ == 'wynik':
                self._zakoncz_wynikiem(bieg, dane, odpowiedz, poczatek)
                return

    def _zakoncz_wynikiem(self, bieg: str, dane: dict, odpowiedz: list,
                          poczatek: float) -> None:
        tekst = dane.get('result') or ''.join(odpowiedz)
        self.sesja = dane.get('session_id') or self.sesja
        self.liczba_biegow += 1
        self.bieg_id = None
        czas = round(time.time() - poczatek, 2)
        blad = bool(dane.get('is_error'))

        # Wyczerpany limit konta przychodzi jako krótka treść odpowiedzi. Zgłaszamy
        # go jako błąd toru, nie jako wynik analizy — inaczej operator zobaczyłby
        # komunikat rozliczeniowy w miejscu odpowiedzi na swoje polecenie.
        if len(tekst) <= DLUGOSC_PODEJRZANEJ_ODPOWIEDZI and _LIMIT_KONTA.search(tekst):
            self.limit_wyczerpany = True
            self.ostatni_blad = tekst.strip()
            self._rozglos(self.id, {
                'typ': 'blad', 'kod': 'limit_konta', 'id_biegu': bieg,
                'komunikat': 'Konto tego toru wyczerpało limit: ' + tekst.strip()})
            if self._dziennik:
                self._dziennik.zapisz({'zdarzenie': 'limit_konta', 'tor': self.id,
                                       'bieg': bieg, 'czas_s': czas})
            return

        if len(tekst) <= DLUGOSC_PODEJRZANEJ_ODPOWIEDZI and _KONTO_BEZ_DOSTEPU.search(tekst):
            self.konto_bez_dostepu = True
            self.ostatni_blad = tekst.strip()
            self._rozglos(self.id, {
                'typ': 'blad', 'kod': 'konto_bez_dostepu', 'id_biegu': bieg,
                'komunikat': 'Konto tego toru nie ma dostępu do Claude Code: '
                             + tekst.strip()})
            if self._dziennik:
                self._dziennik.zapisz({'zdarzenie': 'konto_bez_dostepu',
                                       'tor': self.id, 'bieg': bieg, 'czas_s': czas})
            return

        self.limit_wyczerpany = False
        self.konto_bez_dostepu = False
        self.historia.append({'rola': 'asystent', 'tekst': tekst, 'czas': time.time()})
        self._zapisz_historie()
        self._rozglos(self.id, {
            'typ': 'wynik', 'id_biegu': bieg, 'tekst': tekst,
            'czas_s': czas, 'tury': dane.get('num_turns'),
            'blad': blad, 'sesja': self.sesja})
        if self._dziennik:
            self._dziennik.zapisz({'zdarzenie': 'wynik', 'tor': self.id,
                                   'bieg': bieg, 'czas_s': czas,
                                   'blad': blad, 'dlugosc_wyniku': len(tekst)})

    def _zakoncz_przerwaniem(self, bieg: str, powod: str) -> None:
        self.bieg_id = None
        self.ostatni_blad = powod
        # Sesja jest nie do odzyskania w połowie tury — zamykamy silnik,
        # następny bieg wstanie z `--resume` na zapisanym id sesji.
        with self._blokada:
            if self._silnik is not None:
                try:
                    self._silnik.zamknij(timeout=3.0)
                except Exception:
                    pass
                self._silnik = None
        self._rozglos(self.id, {'typ': 'blad', 'kod': 'przerwany',
                                'id_biegu': bieg, 'komunikat': powod})
        if self._dziennik:
            self._dziennik.zapisz({'zdarzenie': 'przerwanie', 'tor': self.id,
                                   'bieg': bieg, 'powod': powod})
