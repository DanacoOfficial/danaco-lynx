#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Menu podreczne paska zakladek: wpis i puste miejsce paska."""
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
    ocen(ui, "window.lynx.nawiguj('lynx://skroty')")
    time.sleep(1.6)
    ocen(ui, "window.lynx.zapiszUstawienia({ paskaZakladek: true })")
    time.sleep(0.6)

    # Pasek musi miec co pokazac - dokladamy wpis proby.
    ocen(ui, "window.lynx.dodajZakladke('https://proba.test/zakladka', 'Proba paska')")
    time.sleep(1.0)
    sprawdz('zakladka jest na pasku',
            ocen(ui, "[...document.querySelectorAll('#wiersz-zakladek .zakladka-pasek')]"
                     ".some(b => b.title === 'https://proba.test/zakladka')") is True)

    ile = ocen(ui, "(async () => {"
                   " const b = [...document.querySelectorAll('#wiersz-zakladek .zakladka-pasek')]"
                   "   .find(x => x.title === 'https://proba.test/zakladka');"
                   " b.dispatchEvent(new MouseEvent('contextmenu',"
                   " { bubbles: true, clientX: 120, clientY: 90 }));"
                   " await new Promise(r => setTimeout(r, 400));"
                   " const m = document.getElementById('menu-kontekstowe');"
                   " return m ? m.querySelectorAll('button').length : 0; })()")
    sprawdz('menu wpisu ma piec pozycji', ile == 5, ile)

    tekst = ocen(ui, "(async () => {"
                     " const m = document.getElementById('menu-kontekstowe');"
                     " [...m.querySelectorAll('button')]"
                     "   .find(b => b.textContent.includes('Kopiuj adres')).click();"
                     " await new Promise(r => setTimeout(r, 600));"
                     " return document.getElementById('powiadomienia').textContent; })()")
    sprawdz('menu wpisu kopiuje adres', 'Skopiowano adres zak' in str(tekst), tekst)

    ile2 = ocen(ui, "(async () => {"
                    " const p = document.getElementById('wiersz-zakladek');"
                    " p.dispatchEvent(new MouseEvent('contextmenu',"
                    " { bubbles: true, clientX: 400, clientY: 90 }));"
                    " await new Promise(r => setTimeout(r, 400));"
                    " const m = document.getElementById('menu-kontekstowe');"
                    " return m ? m.querySelectorAll('button').length : 0; })()")
    sprawdz('puste miejsce paska ma wlasne menu', ile2 == 3, ile2)

    ocen(ui, "(async () => {"
             " const m = document.getElementById('menu-kontekstowe');"
             " [...m.querySelectorAll('button')]"
             "   .find(b => b.textContent.includes('Dodaj tę stronę')).click();"
             " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.8)
    sprawdz('menu paska dodaje biezaca strone',
            ocen(ui, "[...document.querySelectorAll('#wiersz-zakladek .zakladka-pasek')]"
                     ".some(b => (b.title || '').startsWith('lynx://skroty'))") is True)

    ocen(ui, "(async () => {"
             " const p = document.getElementById('wiersz-zakladek');"
             " p.dispatchEvent(new MouseEvent('contextmenu',"
             " { bubbles: true, clientX: 400, clientY: 90 }));"
             " await new Promise(r => setTimeout(r, 400));"
             " const m = document.getElementById('menu-kontekstowe');"
             " [...m.querySelectorAll('button')]"
             "   .find(b => b.textContent.includes('Ukryj pasek')).click();"
             " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.6)
    sprawdz('menu paska chowa pasek zakladek',
            ocen(ui, "window.lynx.pobierzUstawienia().then(u => u.paskaZakladek)") is False)

    ocen(ui, "window.lynx.zapiszUstawienia({ paskaZakladek: true })")
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
