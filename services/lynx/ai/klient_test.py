#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Klient CLI do smoke-testu rdzenia Danaco AI.

Użycie:
    python3 klient_test.py --port 8795 --token <token> --tor core "powiedz pong"
    python3 klient_test.py --port 8795 --token <token> --konta
"""
from __future__ import annotations

import argparse
import os
import socket
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ws_protokol  # noqa: E402


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument('polecenie', nargs='?', default=None)
    p.add_argument('--host', default='127.0.0.1')
    p.add_argument('--port', type=int, default=8791)
    p.add_argument('--token', required=True)
    p.add_argument('--tor', default='core')
    p.add_argument('--konta', action='store_true', help='tylko wypisz tory')
    p.add_argument('--limit', type=float, default=60.0)
    a = p.parse_args()

    sock = socket.create_connection((a.host, a.port), timeout=10)
    strumien = ws_protokol.uzgodnij_klient(sock, f'{a.host}:{a.port}')
    polaczenie = ws_protokol.PolaczenieWS(sock, strumien, maskuj=True)

    polaczenie.wyslij_json({'typ': 'uwierzytelnij', 'token': a.token,
                            'klient': 'klient-test'})
    powitanie = polaczenie.odbierz_json()
    if not powitanie or not powitanie.get('ok'):
        print(f'ODRZUCONO: {powitanie}')
        return 1
    print(f"powitanie: wersja {powitanie.get('wersja')}, rola {powitanie.get('rola')}")
    for t in powitanie.get('tory') or []:
        print(f"  tor {t['id']:8s} {t['etykieta']:10s} {t.get('email') or '-':35s} "
              f"zalogowany={t['zalogowany']}")
    if a.konta or not a.polecenie:
        polaczenie.zamknij()
        return 0

    polaczenie.wyslij_json({'typ': 'polecenie', 'tor': a.tor, 'tekst': a.polecenie})
    koniec = time.time() + a.limit
    while time.time() < koniec:
        ramka = polaczenie.odbierz_json()
        if ramka is None:
            print('polaczenie zamkniete')
            return 1
        typ = ramka.get('typ')
        if typ == 'delta':
            sys.stdout.write(ramka.get('tekst') or '')
            sys.stdout.flush()
        elif typ == 'przyjeto':
            print(f"przyjeto bieg {ramka.get('id_biegu')} w torze {ramka.get('tor')}")
        elif typ == 'wynik':
            print(f"\n--- wynik ({ramka.get('czas_s')} s, tor {ramka.get('tor')}) ---")
            print(ramka.get('tekst'))
            polaczenie.zamknij()
            return 0
        elif typ == 'blad':
            print(f"\nBLAD [{ramka.get('kod')}] {ramka.get('komunikat')}")
            polaczenie.zamknij()
            return 1
    print('limit czasu')
    polaczenie.zamknij()
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
