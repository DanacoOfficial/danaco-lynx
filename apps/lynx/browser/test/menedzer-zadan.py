#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Menedzer zadan: przejscie do karty i zamkniecie karty z listy procesow."""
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
    ocen(ui, "window.lynx.nowaKarta('https://example.com/zadania-proba')")
    time.sleep(2.5)
    przed = ocen(ui, "document.querySelectorAll('#lista-kart .karta').length")

    ocen(ui, "window.lynx.nawiguj('lynx://zadania')")
    time.sleep(2)
    strona = polacz(cel('lynx://zadania'))
    time.sleep(1.5)

    sprawdz('lista procesow wymienia karty',
            (ocen(strona, "document.querySelectorAll('#ciało .karta-wiersz').length") or 0) > 0)
    sprawdz('wiersz karty ma przycisk przejscia',
            ocen(strona, "[...document.querySelectorAll('#ciało button')]"
                         ".some(b => b.textContent === 'Przejdź')") is True)
    sprawdz('wiersz karty ma zamkniecie karty',
            ocen(strona, "[...document.querySelectorAll('#ciało button')]"
                         ".some(b => b.textContent === 'Zamknij kartę')") is True)

    ocen(strona, "[...document.querySelectorAll('#ciało button')]"
                 ".filter(b => b.textContent === 'Zamknij kartę')[0].click()")
    for _ in range(12):
        time.sleep(0.5)
        po = ocen(ui, "document.querySelectorAll('#lista-kart .karta').length")
        if po and przed and po < przed:
            break
    sprawdz('zamkniecie z menedzera zdejmuje karte z paska',
            bool(po and przed and po < przed), (przed, po))

    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
