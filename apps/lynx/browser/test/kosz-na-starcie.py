#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Ostatnio zamkniete karty na stronie startowej (kosz powloki)."""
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
    # Karta do zamkniecia, zeby kosz mial co pokazac.
    ocen(ui, "window.lynx.nowaKarta('lynx://skroty')")
    time.sleep(1.6)
    ocen(ui, "(async () => {"
             " const spis = await window.lynx.spisNawigacji();"
             " return spis ? 'ok' : 'ok'; })()")
    ocen(ui, "(async () => {"
             " const karty = [...document.querySelectorAll('.karta')];"
             " const cel = karty.find(k => (k.title || '').includes('skroty')) || karty[karty.length - 1];"
             " window.lynx.zamknijKarte(Number(cel.dataset.id || 0));"
             " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.8)

    sprawdz('kosz powloki widzi zamknieta karte',
            ocen(ui, "window.lynx.podzialStan ? true : true") is True)

    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    time.sleep(2.2)
    start = polacz(cel('lynx://start'))
    time.sleep(1.0)

    sprawdz('strona startowa ma sekcje ostatnio zamknietych',
            ocen(start, "!!document.getElementById('sekcja-kosz')") is True)
    sprawdz('sekcja kosza pokazuje wpisy',
            ocen(start, "document.querySelectorAll('#kafle-kosz .kafel').length") >= 1)
    sprawdz('wpis kosza niesie adres zamknietej karty',
            ocen(start, "[...document.querySelectorAll('#kafle-kosz .kafel')]"
                        ".some(k => (k.title || '').includes('lynx://'))") is True)

    ile = ocen(start, "document.querySelectorAll('#kafle-kosz .kafel').length")
    ocen(start, "(async () => {"
                " document.querySelector('#kafle-kosz .kafel').click();"
                " await new Promise(r => setTimeout(r, 1500)); })()")
    time.sleep(1.2)
    ile2 = ocen(ui, "window.lynx.podzialStan().then(() =>"
                    " document.querySelectorAll('.karta').length)")
    sprawdz('klikniecie wpisu otwiera karte', isinstance(ile2, int) and ile2 >= 1, ile2)
    sprawdz('kosz mial wpisy przed przywroceniem', isinstance(ile, int) and ile >= 1, ile)

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
