#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Spis nawigacji pod prawym przyciskiem strzalek wstecz/dalej."""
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
    ocen(ui, "window.lynx.nowaKarta('lynx://start')")
    time.sleep(1.6)
    for adres in ('lynx://zakladki', 'lynx://historia', 'lynx://skroty'):
        ocen(ui, "window.lynx.nawiguj('%s')" % adres)
        time.sleep(1.4)

    spis = ocen(ui, "window.lynx.spisNawigacji().then(s => JSON.stringify(s))")
    sprawdz('spis nawigacji wraca z wpisami wstecz',
            isinstance(spis, str) and 'zakladki' in spis and 'historia' in spis, spis)
    sprawdz('spis nawigacji nie ma jeszcze wpisow w przod',
            ocen(ui, "window.lynx.spisNawigacji().then(s => s.dalej.length)") == 0)

    ile = ocen(ui, "(async () => {"
                   " const b = document.getElementById('przycisk-wstecz');"
                   " b.dispatchEvent(new MouseEvent('contextmenu',"
                   " { bubbles: true, clientX: 30, clientY: 60 }));"
                   " await new Promise(r => setTimeout(r, 500));"
                   " const m = document.getElementById('menu-kontekstowe');"
                   " return m ? m.querySelectorAll('button').length : 0; })()")
    sprawdz('prawy przycisk na strzalce otwiera spis', isinstance(ile, int) and ile >= 3, ile)

    ocen(ui, "(async () => {"
             " const m = document.getElementById('menu-kontekstowe');"
             " m.querySelectorAll('button')[1].click();"
             " await new Promise(r => setTimeout(r, 1500)); })()")
    time.sleep(1.2)
    biezacy = ocen(ui, "document.getElementById('pole-adresu').value")
    sprawdz('skok ze spisu cofa o dwie strony', 'zakladki' in str(biezacy), biezacy)
    sprawdz('po skoku spis ma wpisy w przod',
            ocen(ui, "window.lynx.spisNawigacji().then(s => s.dalej.length)") >= 2)
    sprawdz('skok poza zakres jest odrzucany',
            ocen(ui, "window.lynx.idzDoWpisuNawigacji(999)") is False)

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
