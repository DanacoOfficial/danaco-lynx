#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Pasek kart: zamykanie kart na lewo i przechodzenie kolkiem myszy."""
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


def liczbaKart(ui):
    return ocen(ui, "document.querySelectorAll('#lista-kart .karta').length")


def aktywna(ui):
    return ocen(ui, "(document.querySelector('#lista-kart .karta.aktywna') || {}).dataset"
                    " && document.querySelector('#lista-kart .karta.aktywna').dataset.id")


def main():
    ui = polacz(cel('ui/index.html'))
    for adres in ('https://example.com/a', 'https://example.com/b', 'https://example.com/c'):
        ocen(ui, "window.lynx.nowaKarta('%s')" % adres)
        time.sleep(0.8)
    time.sleep(1.2)
    przed = liczbaKart(ui)
    sprawdz('pasek ma cztery karty proby', przed and przed >= 4, przed)

    # Kolko myszy: w prawo na nastepna, w lewo na poprzednia.
    ostatnia = aktywna(ui)
    ocen(ui, "document.getElementById('lista-kart')"
             ".dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }))")
    time.sleep(0.6)
    poprzednia = aktywna(ui)
    sprawdz('kolko w gore przechodzi na poprzednia karte', poprzednia != ostatnia,
            (ostatnia, poprzednia))
    ocen(ui, "document.getElementById('lista-kart')"
             ".dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }))")
    time.sleep(0.6)
    sprawdz('kolko w dol wraca na nastepna karte', aktywna(ui) == ostatnia,
            (ostatnia, aktywna(ui)))

    # Zamykanie kart na lewo: ostatnia karta zostaje sama (poza przypietymi).
    ocen(ui, "window.lynx.zamknijNaLewo(Number([...document.querySelectorAll('#lista-kart .karta')]"
             ".pop().dataset.id))")
    for _ in range(12):
        time.sleep(0.4)
        po = liczbaKart(ui)
        if po == 1:
            break
    sprawdz('zamkniecie na lewo zostawia jedna karte', po == 1, (przed, po))

    ocen(ui, "window.lynx.zamknijNaLewo(Number(document.querySelector('#lista-kart .karta')"
             ".dataset.id))")
    time.sleep(0.8)
    sprawdz('zamkniecie na lewo pierwszej karty niczego nie rusza', liczbaKart(ui) == 1,
            liczbaKart(ui))

    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
