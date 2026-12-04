#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zakres dat na stronie historii: zawezanie listy polami "od" i "do"."""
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
    ocen(ui, "window.lynx.nawiguj('lynx://historia')")
    time.sleep(2)
    strona = polacz(cel('lynx://historia'))

    # Wpisy proby z roznych lat - wstawiamy przez mostek strony historii,
    # zeby nie zalezec od tego, co akurat lezy w profilu.
    for czas, tytul in (('2020-03-01T10:00:00.000Z', 'Stary wpis proby'),
                        ('2026-09-17T10:00:00.000Z', 'Nowy wpis proby')):
        ocen(strona, "window.lynxWewnetrzne.historiaPrzywroc("
                     "{ url: 'https://proba.example/%s', tytul: '%s', czas: '%s' })"
             % (czas[:4], tytul, czas))
    ocen(strona, "location.reload()")
    time.sleep(1.5)
    strona = polacz(cel('lynx://historia'))
    time.sleep(1.0)

    def wiersze():
        return ocen(strona, "document.querySelectorAll('#lista .wpis').length")

    def widacTytul(tytul):
        return ocen(strona, "document.getElementById('lista').textContent.includes('%s')" % tytul)

    sprawdz('oba wpisy proby sa na liscie',
            widacTytul('Stary wpis proby') is True and widacTytul('Nowy wpis proby') is True)

    ocen(strona, "(() => { const p = document.getElementById('od'); p.value = '2026-01-01';"
                 " p.dispatchEvent(new Event('change')) })()")
    time.sleep(1.0)
    sprawdz('pole "od" odcina stary wpis', widacTytul('Stary wpis proby') is False)
    sprawdz('pole "od" zostawia nowy wpis', widacTytul('Nowy wpis proby') is True)

    ocen(strona, "(() => { const o = document.getElementById('od'); o.value = '';"
                 " o.dispatchEvent(new Event('change'));"
                 " const d = document.getElementById('do'); d.value = '2020-12-31';"
                 " d.dispatchEvent(new Event('change')) })()")
    time.sleep(1.0)
    sprawdz('pole "do" odcina nowy wpis', widacTytul('Nowy wpis proby') is False)
    sprawdz('pole "do" zostawia stary wpis', widacTytul('Stary wpis proby') is True)

    ocen(strona, "(() => { const d = document.getElementById('do'); d.value = 'wczoraj';"
                 " d.dispatchEvent(new Event('change')) })()")
    time.sleep(1.0)
    sprawdz('bledna data nie chowa historii', (wiersze() or 0) > 0, wiersze())

    ocen(strona, "(() => { const d = document.getElementById('do'); d.value = '';"
                 " d.dispatchEvent(new Event('change')) })()")
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
