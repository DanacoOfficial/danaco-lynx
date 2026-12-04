#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Przeciaganie zakladek na pasku - kolejnosc zmieniana mysza."""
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
    ocen(ui, "window.lynx.zapiszUstawienia({ paskaZakladek: true })")
    for adres, tytul in (('https://proba.test/a', 'Alfa proby'),
                         ('https://proba.test/b', 'Beta proby')):
        ocen(ui, "window.lynx.dodajZakladke('%s', '%s')" % (adres, tytul))
        time.sleep(0.8)
    time.sleep(0.8)

    sprawdz('wpisy paska niosa identyfikator zakladki',
            ocen(ui, "document.querySelectorAll('#wiersz-zakladek [data-zakladka]').length") >= 2)
    sprawdz('wpis paska da sie przeciagnac',
            ocen(ui, "[...document.querySelectorAll('#wiersz-zakladek [data-zakladka]')]"
                     ".every(w => w.draggable === true)") is True)

    przed = ocen(ui, "[...document.querySelectorAll('#wiersz-zakladek .zakladka-pasek')]"
                     ".map(w => w.title).join('|')")
    wynik = ocen(ui, "(async () => {"
                     " const spis = [...document.querySelectorAll('#wiersz-zakladek [data-zakladka]')];"
                     " const a = spis[spis.length - 2], b = spis[spis.length - 1];"
                     " const dane = new DataTransfer();"
                     " dane.setData('text/plain', 'zakladka:' + a.dataset.zakladka);"
                     " b.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dane }));"
                     " await new Promise(r => setTimeout(r, 900));"
                     " return 'ok'; })()")
    time.sleep(0.8)
    po = ocen(ui, "[...document.querySelectorAll('#wiersz-zakladek .zakladka-pasek')]"
                  ".map(w => w.title).join('|')")
    sprawdz('przeciagniecie zmienia kolejnosc paska', przed != po, '%s -> %s' % (przed, po))
    sprawdz('przeciagniecie nie gubi zadnego wpisu',
            len(str(przed).split('|')) == len(str(po).split('|')), po)
    sprawdz('upuszczenie obcej tresci nie rusza paska',
            ocen(ui, "(async () => {"
                     " const spis = [...document.querySelectorAll('#wiersz-zakladek [data-zakladka]')];"
                     " const przed = spis.map(w => w.dataset.zakladka).join('|');"
                     " const dane = new DataTransfer();"
                     " dane.setData('text/plain', 'cokolwiek');"
                     " spis[0].dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dane }));"
                     " await new Promise(r => setTimeout(r, 600));"
                     " return przed === [...document.querySelectorAll('#wiersz-zakladek [data-zakladka]')]"
                     "   .map(w => w.dataset.zakladka).join('|'); })()") is True)

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
