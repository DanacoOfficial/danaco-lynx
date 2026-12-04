#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Szukanie w ustawieniach: odsiewanie sekcji i meldunek o wyniku."""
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
    ocen(ui, "window.lynx.nawiguj('lynx://ustawienia')")
    time.sleep(2.0)
    ust = polacz(cel('lynx://ustawienia'))

    sprawdz('strona ustawien ma pole szukania',
            ocen(ust, "!!document.getElementById('szukaj-ustawien')") is True)

    ocen(ust, "(async () => {"
              " const p = document.getElementById('szukaj-ustawien');"
              " p.value = 'usypiaj';"
              " p.dispatchEvent(new Event('input', { bubbles: true }));"
              " await new Promise(r => setTimeout(r, 300)); })()")
    sprawdz('fraza zostawia tylko pasujace sekcje',
            ocen(ust, "[...document.querySelectorAll('.uklad section')]"
                      ".filter(s => !s.classList.contains('odsiane')).length") == 1)
    sprawdz('meldunek podaje liczbe sekcji',
            'Pasujące sekcje: 1' in str(ocen(ust, "document.getElementById('wynik-szukania').textContent")))
    sprawdz('odsylacz spisu gasnie razem z sekcja',
            ocen(ust, "document.querySelectorAll('.spis a.odsiany').length") >= 1)

    ocen(ust, "(async () => {"
              " const p = document.getElementById('szukaj-ustawien');"
              " p.value = 'zzzznieistniejace';"
              " p.dispatchEvent(new Event('input', { bubbles: true }));"
              " await new Promise(r => setTimeout(r, 300)); })()")
    sprawdz('brak trafien melduje sie wprost',
            'Nic nie pasuje' in str(ocen(ust, "document.getElementById('wynik-szukania').textContent")))

    ocen(ust, "(async () => {"
              " const p = document.getElementById('szukaj-ustawien');"
              " p.value = '';"
              " p.dispatchEvent(new Event('input', { bubbles: true }));"
              " await new Promise(r => setTimeout(r, 300)); })()")
    sprawdz('puste pole przywraca wszystkie sekcje',
            ocen(ust, "document.querySelectorAll('.uklad section.odsiane').length") == 0)

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
