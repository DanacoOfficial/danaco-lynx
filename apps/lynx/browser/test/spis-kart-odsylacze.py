#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Spis otwartych kart jako lista odsylaczy Markdown."""
import os
import sys
import time

import json
import socket
import urllib.request

sys.path.insert(0, os.environ.get('LYNX_AI_KATALOG') or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol  # noqa: E402

PORT = os.environ.get('LYNX_PORT', '9222')
licznik_id = [900]
stan = {'zaliczone': 0, 'bledy': []}


def cel(fragment):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT)):
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    raise SystemExit('nie ma celu: ' + fragment)


def polacz(url):
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=120)
    st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + PORT, url.split(PORT, 1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)


def ocen(p, wyrazenie):
    licznik_id[0] += 1
    ident = licznik_id[0]
    p.wyslij_json({'id': ident, 'method': 'Runtime.evaluate',
                   'params': {'expression': wyrazenie, 'awaitPromise': True,
                              'returnByValue': True}})
    while True:
        r = p.odbierz_json()
        if r is None:
            return None
        if r.get('id') == ident:
            wynik = r.get('result', {})
            if 'exceptionDetails' in wynik:
                return {'blad': str(wynik['exceptionDetails'])[:200]}
            return wynik.get('result', {}).get('value')


def sprawdz(nazwa, warunek, szczegol=''):
    if warunek:
        stan['zaliczone'] += 1
        print('  OK   %s' % nazwa)
    else:
        stan['bledy'].append(nazwa)
        print('  BLAD %s %s' % (nazwa, szczegol))


def podsumuj():
    print('\nZaliczone: %d, bledy: %d' % (stan['zaliczone'], len(stan['bledy'])))
    for b in stan['bledy']:
        print('  - ' + b)
    return 1 if stan['bledy'] else 0


def main():
    ui = polacz(cel('ui/index.html'))
    wynik = ocen(ui, "window.lynxPowloka.spisKart(["
                     "{ tytul: 'Wyrok  I CSK 1/20 ', url: 'https://danaco-lex.pl/w/1' },"
                     "{ tytul: 'Karta prywatna', url: 'https://tajne.example/', prywatna: true },"
                     "{ tytul: 'Bez adresu', url: '' },"
                     "{ tytul: '', url: 'https://przyklad.pl/bez-tytulu' }])")
    wiersze = str(wynik).split('\n')

    sprawdz('kazdy wiersz to punkt listy',
            all(w.startswith('- [') for w in wiersze), wynik)
    sprawdz('tytul jest oczyszczony z nadmiaru spacji',
            '- [Wyrok I CSK 1/20](https://danaco-lex.pl/w/1)' in wiersze, wynik)
    sprawdz('karta prywatna nie trafia do spisu', 'tajne.example' not in str(wynik), wynik)
    sprawdz('karta bez adresu nie trafia do spisu', 'Bez adresu' not in str(wynik), wynik)
    sprawdz('karta bez tytulu ma w nim swoj adres',
            any('przyklad.pl/bez-tytulu' in w for w in wiersze), wynik)
    sprawdz('spis ma tyle wierszy, ile kart do wypisania', len(wiersze) == 2, wynik)

    pusty = ocen(ui, "window.lynxPowloka.spisKart([])")
    sprawdz('pusty spis to pusty ciag', pusty == '', pusty)
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
