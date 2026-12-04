#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Smoke-test rdzenia Danaco AI — jedno połączenie, cztery tory równolegle.

Uruchamia serwer na silniku `atrapa` (bez zużycia subskrypcji), zleca po jednym
poleceniu w każdym torze i sprawdza, że:
  1. powitanie zwraca komplet torów z rejestru `konta.py`,
  2. każdy tor przyjmuje polecenie i zwraca własny wynik (pole `tor` zgadza się),
  3. biegi idą równolegle — wszystkie cztery domykają się przed limitem,
  4. rola `obserwator` dostaje `brak_uprawnien` na `polecenie`,
  5. nieznany tor kończy się błędem `nieznany_tor`, a nie awarią serwera,
  6. odpowiedź na `stop` niesie samo przyjęcie żądania, bez mylącego snapshotu stanu.

Kod wyjścia 0 = wszystko przeszło.
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time

KORZEN = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, KORZEN)
import ws_protokol  # noqa: E402

def _wolny_port() -> int:
    """Wolny port pętli lokalnej. Stałe 8796 zajęła inna usługa serwera
    (audyt 07.10.2026) — smoke-test trafiał w cudzy serwer HTTP (403)."""
    if os.environ.get('LYNX_AI_SMOKE_PORT'):
        return int(os.environ['LYNX_AI_SMOKE_PORT'])
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


PORT = _wolny_port()
LIMIT_S = 30.0
bledy = []


def sprawdz(warunek: bool, opis: str) -> None:
    print(('  OK   ' if warunek else '  BLAD ') + opis)
    if not warunek:
        bledy.append(opis)


def polacz(token: str):
    sock = socket.create_connection(('127.0.0.1', PORT), timeout=10)
    strumien = ws_protokol.uzgodnij_klient(sock, f'127.0.0.1:{PORT}')
    p = ws_protokol.PolaczenieWS(sock, strumien, maskuj=True)
    p.wyslij_json({'typ': 'uwierzytelnij', 'token': token, 'klient': 'smoke'})
    return p, p.odbierz_json()


def main() -> int:
    katalog_pracy = tempfile.mkdtemp(prefix='lynx-ai-smoke-')
    proces = subprocess.Popen(
        [sys.executable, os.path.join(KORZEN, 'serwer.py'),
         '--port', str(PORT), '--host', '127.0.0.1',
         '--silnik', 'atrapa', '--katalog', katalog_pracy],
        cwd=KORZEN, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        time.sleep(2.5)
        with open(os.path.join(KORZEN, 'konfiguracja', 'token'), encoding='utf-8') as fh:
            token = fh.read().strip()

        print('1. Powitanie i rejestr torów')
        p, powitanie = polacz(token)
        sprawdz(bool(powitanie and powitanie.get('ok')), 'powitanie ok=True')
        tory = [t['id'] for t in (powitanie.get('tory') or [])]
        sprawdz(tory == ['core', 'group', 'eadmin', 'compl'],
                f'cztery tory w kolejności rejestru: {tory}')
        sprawdz(all('token' not in json.dumps(t) for t in (powitanie.get('tory') or [])),
                'opis torów nie zawiera tokenów')

        print('2. Cztery biegi równolegle')
        for ident in tory:
            p.wyslij_json({'typ': 'polecenie', 'tor': ident,
                           'tekst': f'pong z toru {ident}'})
        wyniki = {}
        przyjete = set()
        koniec = time.time() + LIMIT_S
        while time.time() < koniec and len(wyniki) < len(tory):
            ramka = p.odbierz_json()
            if ramka is None:
                break
            if ramka.get('typ') == 'przyjeto':
                przyjete.add(ramka.get('tor'))
            elif ramka.get('typ') == 'wynik':
                wyniki[ramka.get('tor')] = ramka
        sprawdz(przyjete == set(tory), f'wszystkie tory przyjęły polecenie: {sorted(przyjete)}')
        sprawdz(set(wyniki) == set(tory), f'wyniki ze wszystkich torów: {sorted(wyniki)}')
        sprawdz(all(w.get('tekst') == 'PONG' for w in wyniki.values()),
                'każdy tor zwrócił własny wynik PONG')

        print('3. Kontekst strony dołączany do polecenia')
        p.wyslij_json({'typ': 'polecenie', 'tor': 'core', 'tekst': 'streszcz',
                       'kontekst': {'url': 'https://example.test/a',
                                    'tytul': 'Test', 'tekst': 'Treść strony.'}})
        ze_startem = False
        koniec = time.time() + LIMIT_S
        while time.time() < koniec:
            ramka = p.odbierz_json()
            if ramka is None:
                break
            if ramka.get('typ') == 'start' and ramka.get('tor') == 'core':
                ze_startem = bool(ramka.get('kontekst'))
            if ramka.get('typ') == 'wynik' and ramka.get('tor') == 'core':
                break
        sprawdz(ze_startem, 'ramka start oznacza bieg z kontekstem strony')

        print('4. Nieznany tor')
        p.wyslij_json({'typ': 'polecenie', 'tor': 'nie-ma-takiego', 'tekst': 'x'})
        ramka = p.odbierz_json()
        sprawdz(bool(ramka) and ramka.get('kod') == 'nieznany_tor',
                f"nieznany tor daje błąd nieznany_tor: {ramka and ramka.get('kod')}")

        print('5. Przerwanie biegu')
        p.wyslij_json({'typ': 'stop', 'tor': 'core'})
        ramka = p.odbierz_json()
        sprawdz(bool(ramka) and ramka.get('typ') == 'stop'
                and 'przyjeto' in ramka and 'zajety' not in ramka,
                f'odpowiedź na stop mówi tylko o przyjęciu żądania: {ramka}')

        print('6. Historia i stan')
        p.wyslij_json({'typ': 'historia', 'tor': 'core'})
        ramka = p.odbierz_json()
        sprawdz(bool(ramka) and ramka.get('typ') == 'historia'
                and len(ramka.get('pozycje') or []) >= 2,
                'historia toru core zawiera polecenia i odpowiedzi')
        p.wyslij_json({'typ': 'stan'})
        ramka = p.odbierz_json()
        sprawdz(bool(ramka) and len(ramka.get('tory') or []) == 4,
                'stan bez pola tor zwraca wszystkie cztery tory')

        print('7. Rola obserwatora')
        plik_klientow = os.path.join(KORZEN, 'konfiguracja', 'klienci.json')
        istnial = os.path.isfile(plik_klientow)
        if not istnial:
            with open(plik_klientow, 'w', encoding='utf-8') as fh:
                json.dump({'klienci': [{'nazwa': 'smoke-obserwator',
                                        'token': 'smoke-token-obserwatora',
                                        'rola': 'obserwator'}]}, fh)
            os.chmod(plik_klientow, 0o600)
            p.zamknij()
            proces.terminate()
            proces.wait(timeout=5)
            proces = subprocess.Popen(
                [sys.executable, os.path.join(KORZEN, 'serwer.py'),
                 '--port', str(PORT), '--host', '127.0.0.1',
                 '--silnik', 'atrapa', '--katalog', katalog_pracy],
                cwd=KORZEN, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            time.sleep(2.5)
            p2, pow2 = polacz('smoke-token-obserwatora')
            sprawdz(bool(pow2) and pow2.get('rola') == 'obserwator',
                    'obserwator uwierzytelniony z rolą obserwator')
            p2.wyslij_json({'typ': 'polecenie', 'tor': 'core', 'tekst': 'x'})
            ramka = p2.odbierz_json()
            sprawdz(bool(ramka) and ramka.get('kod') == 'brak_uprawnien',
                    'obserwator nie może zlecić biegu')
            p2.zamknij()
            os.unlink(plik_klientow)
        else:
            print('  POMINIETO (istnieje własny klienci.json — nie nadpisuję)')
            p.zamknij()
    finally:
        proces.terminate()
        try:
            proces.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proces.kill()

    print()
    if bledy:
        print(f'NIEPOWODZENIE: {len(bledy)} sprawdzeń nie przeszło')
        for b in bledy:
            print(' - ' + b)
        return 1
    print('SMOKE-TEST PRZESZEDŁ')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
