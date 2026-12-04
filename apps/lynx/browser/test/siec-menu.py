#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Menu podreczne wiersza podgladu sieci: adres, curl, host, nowa karta."""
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
    ocen(ui, "window.lynx.konsola.panel(true)")
    time.sleep(0.5)
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:%s/json/version')" % PORT)
    time.sleep(2.5)
    ocen(ui, "document.getElementById('zakladka-siec').click()")
    time.sleep(1.2)

    ile = ocen(ui, "document.querySelectorAll('#siec-lista tr').length")
    sprawdz('tabela sieci ma wiersze', isinstance(ile, int) and ile >= 1, ile)

    ile2 = ocen(ui, "(async () => {"
                    " const tr = document.querySelector('#siec-lista tr');"
                    " tr.dispatchEvent(new MouseEvent('contextmenu',"
                    " { bubbles: true, clientX: 200, clientY: 300 }));"
                    " await new Promise(r => setTimeout(r, 400));"
                    " const m = document.getElementById('menu-kontekstowe');"
                    " return m ? m.querySelectorAll('button').length : 0; })()")
    sprawdz('prawy przycisk na wierszu otwiera menu', ile2 == 4, ile2)

    tekst = ocen(ui, "(async () => {"
                     " const m = document.getElementById('menu-kontekstowe');"
                     " [...m.querySelectorAll('button')]"
                     "   .find(b => b.textContent.includes('curl')).click();"
                     " await new Promise(r => setTimeout(r, 600));"
                     " return document.getElementById('powiadomienia').textContent; })()")
    sprawdz('menu kopiuje polecenie curl', 'curl' in str(tekst), tekst)

    ocen(ui, "(async () => {"
             " const tr = document.querySelector('#siec-lista tr');"
             " tr.dispatchEvent(new MouseEvent('contextmenu',"
             " { bubbles: true, clientX: 200, clientY: 300 }));"
             " await new Promise(r => setTimeout(r, 400));"
             " const m = document.getElementById('menu-kontekstowe');"
             " [...m.querySelectorAll('button')]"
             "   .find(b => b.textContent.includes('host')).click();"
             " await new Promise(r => setTimeout(r, 600)); })()")
    sprawdz('menu wstawia host do filtru',
            '127.0.0.1' in str(ocen(ui, "document.getElementById('konsola-filtr').value")))
    ocen(ui, "document.getElementById('konsola-filtr').value = ''")

    karty0 = ocen(ui, "document.querySelectorAll('.karta').length")
    ocen(ui, "(async () => {"
             " const tr = document.querySelector('#siec-lista tr');"
             " tr.dispatchEvent(new MouseEvent('contextmenu',"
             " { bubbles: true, clientX: 200, clientY: 300 }));"
             " await new Promise(r => setTimeout(r, 400));"
             " const m = document.getElementById('menu-kontekstowe');"
             " [...m.querySelectorAll('button')]"
             "   .find(b => b.textContent.includes('nowej karcie')).click();"
             " await new Promise(r => setTimeout(r, 1500)); })()")
    time.sleep(1.0)
    karty1 = ocen(ui, "document.querySelectorAll('.karta').length")
    sprawdz('menu otwiera zadanie w nowej karcie', karty1 == karty0 + 1,
            '%s -> %s' % (karty0, karty1))
    ocen(ui, "window.lynx.konsola.panel(false)")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
