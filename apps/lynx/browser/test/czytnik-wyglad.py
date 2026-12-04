#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wyglad trybu czytnika: kroj, szerokosc kolumny i trwalosc ustawienia."""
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
    ocen(ui, "window.lynx.nawiguj('lynx://czytnik')")
    time.sleep(2)
    strona = polacz(cel('lynx://czytnik'))
    time.sleep(0.8)

    def klasa(nazwa):
        return ocen(strona, "document.getElementById('czytnik').classList.contains('%s')" % nazwa)

    sprawdz('czytnik startuje bez szeryfow', klasa('szeryfowy') is False)

    ocen(strona, "document.getElementById('kroj').click()")
    time.sleep(0.5)
    sprawdz('przycisk wlacza kroj szeryfowy', klasa('szeryfowy') is True)
    sprawdz('etykieta przycisku odwraca sie',
            ocen(strona, "document.getElementById('kroj').textContent") == 'Bezszeryfowy')

    ocen(strona, "document.getElementById('szerokosc').click()")
    time.sleep(0.5)
    sprawdz('przycisk poszerza kolumne', klasa('szeroka') is True)

    zapisane = ocen(strona, "window.lynxWewnetrzne.ustawieniaPobierz()"
                            ".then(u => u.czytnikKroj + '/' + u.czytnikSzerokosc)")
    sprawdz('wyglad idzie do ustawien', zapisane == 'szeryfowy/szeroka', zapisane)

    ocen(strona, "location.reload()")
    time.sleep(1.5)
    strona = polacz(cel('lynx://czytnik'))
    time.sleep(0.8)
    sprawdz('po przeladowaniu kroj zostaje', klasa('szeryfowy') is True)
    sprawdz('po przeladowaniu szerokosc zostaje', klasa('szeroka') is True)

    # Sprzatanie: wracamy do wygladu domyslnego, zeby kolejne przeglady
    # zastawaly czytnik w stanie wyjsciowym.
    ocen(strona, "window.lynxWewnetrzne.ustawieniaZapisz("
                 "{ czytnikKroj: 'bezszeryfowy', czytnikSzerokosc: 'waska', czytnikSkala: '1' })")
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
