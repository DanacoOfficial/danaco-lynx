#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kafel notatnika na pulpicie: piec ostatnich notatek i wejscie do notatnika."""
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
    ocen(ui, "window.lynx.nawiguj('lynx://notatki')")
    time.sleep(2)
    notatki = polacz(cel('lynx://notatki'))
    for i in range(2):
        ocen(notatki, "window.lynxWewnetrzne.notatkiDodaj("
                      "{ tytul: 'Notatka proby %d', tresc: 'tresc', etykiety: ['proba'] })" % i)
    time.sleep(0.6)

    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    time.sleep(2.5)
    start = polacz(cel('lynx://start'))
    time.sleep(1.2)

    def tekstKafla():
        return ocen(start, "(() => { const w = [...document.querySelectorAll('.widzet')]"
                           ".find(x => x.textContent.includes('Notatnik'));"
                           " return w ? w.textContent : '' })()")

    sprawdz('kafel notatnika jest na pulpicie', 'Notatnik' in str(tekstKafla()), tekstKafla())
    sprawdz('kafel wymienia notatke proby', 'Notatka proby 1' in str(tekstKafla()), tekstKafla())
    sprawdz('kafel liczy notatki',
            any(c.isdigit() for c in str(tekstKafla())), tekstKafla())
    sprawdz('kafel pokazuje najwyzej piec notatek',
            ocen(start, "(() => { const w = [...document.querySelectorAll('.widzet')]"
                        ".find(x => x.textContent.includes('Notatnik'));"
                        " return w ? w.querySelectorAll('.odsylacz-widzetu').length : -1 })()") <= 5)

    # Sprzatanie: zdejmujemy notatki proby ze strony notatnika.
    ocen(ui, "window.lynx.nawiguj('lynx://notatki')")
    time.sleep(2)
    sprzatanie = polacz(cel('lynx://notatki'))
    ocen(sprzatanie, "window.lynxWewnetrzne.notatkiLista('Notatka proby').then(s =>"
                     " Promise.all(s.map(x => window.lynxWewnetrzne.notatkiUsun(x.id))))")
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
