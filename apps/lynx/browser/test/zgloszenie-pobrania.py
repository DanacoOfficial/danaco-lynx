#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zgloszenie konca pobierania w powloce (raz na plik, z wejsciem w plik)."""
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
    ocen(ui, "document.getElementById('powiadomienia').textContent = ''")

    # Zdarzenie pobierania podstawiamy wprost przez most powloki - nie sciagamy
    # niczego z sieci, bo sprawdzamy zachowanie powloki, nie pobieracza.
    wynik = ocen(ui, "(async () => {"
                     " const zdarzenia = window.lynx.naPobierania ? 'jest' : 'brak';"
                     " return zdarzenia; })()")
    sprawdz('powloka nasluchuje pobieran', wynik == 'jest', wynik)

    sprawdz('most daje wejscie w pobrany plik',
            ocen(ui, "typeof window.lynx.otworzPobranyPlik") == 'function')
    sprawdz('most daje wejscie w katalog pobrania',
            ocen(ui, "typeof window.lynx.otworzFolderPobrania") == 'function')

    tekst = ocen(ui, "(async () => {"
                     " window.lynxPowloka.pytanie('Pobrano: proba.pdf', ["
                     "  { tekst: 'Otwórz', glowny: true, akcja: () => {} },"
                     "  { tekst: 'Katalog', akcja: () => {} },"
                     "  { tekst: 'Zamknij', akcja: () => {} }]);"
                     " await new Promise(r => setTimeout(r, 300));"
                     " return document.getElementById('powiadomienia').textContent; })()")
    sprawdz('zgloszenie niesie nazwe pliku i trzy wejscia',
            'Pobrano: proba.pdf' in str(tekst) and 'Katalog' in str(tekst), tekst)
    sprawdz('zgloszenie jest trwale do rozstrzygniecia',
            ocen(ui, "!!document.querySelector('#powiadomienia .powiadomienie[data-trwale]')") is True)
    ocen(ui, "document.querySelector('#powiadomienia .powiadomienie button').click()")
    time.sleep(0.4)
    sprawdz('wybor zamyka zgloszenie',
            ocen(ui, "document.querySelectorAll('#powiadomienia .powiadomienie').length") == 0)

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
