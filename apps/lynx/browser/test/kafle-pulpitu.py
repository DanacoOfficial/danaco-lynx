#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wlasne kafle pulpitu: dodanie i zdjecie wprost ze strony startowej."""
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
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    time.sleep(2.0)
    start = polacz(cel('lynx://start'))

    sprawdz('sekcja wlasnych kafli jest zawsze widoczna',
            ocen(start, "!document.getElementById('sekcja-moje').classList.contains('ukryty')") is True)
    sprawdz('pulpit ma formularz dodania kafla',
            ocen(start, "!!document.getElementById('dodaj-kafel')") is True)

    ile0 = ocen(start, "document.querySelectorAll('#kafle-moje .moj').length")
    ocen(start, "(async () => {"
                " document.getElementById('nowy-kafel-nazwa').value = 'Proba kafla';"
                " document.getElementById('nowy-kafel-adres').value = 'przyklad.test';"
                " document.getElementById('dodaj-kafel').requestSubmit();"
                " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.6)
    ile1 = ocen(start, "document.querySelectorAll('#kafle-moje .moj').length")
    sprawdz('kafel dodany z pulpitu pojawia sie na liscie', ile1 == ile0 + 1, '%s -> %s' % (ile0, ile1))
    sprawdz('adres bez protokolu dostaje https',
            ocen(start, "[...document.querySelectorAll('#kafle-moje .kafel')]"
                        ".some(k => k.title === 'https://przyklad.test')") is True)
    sprawdz('kafel zapisany w personalizacji konta',
            ocen(start, "window.lynxWewnetrzne.kontaAktywne()"
                        ".then(k => k.personalizacja.pulpit.kafle.some(p => p.nazwa === 'Proba kafla'))") is True)

    # Kolejnosc: dokladamy drugi kafel i przeciagamy go przed pierwszy.
    ocen(start, "(async () => {"
                " document.getElementById('nowy-kafel-nazwa').value = 'Druga proba';"
                " document.getElementById('nowy-kafel-adres').value = 'druga.test';"
                " document.getElementById('dodaj-kafel').requestSubmit();"
                " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.6)
    kolejnosc = ocen(start, "[...document.querySelectorAll('#kafle-moje .kafel .nazwa')]"
                            ".map(w => w.textContent).join('|')")
    ocen(start, "(async () => {"
                " const spis = [...document.querySelectorAll('#kafle-moje .moj')];"
                " const a = spis[spis.length - 1], b = spis[spis.length - 2];"
                " const dane = new DataTransfer();"
                " dane.setData('text/plain', 'kafel:' + a.dataset.kafel);"
                " b.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dane }));"
                " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.6)
    kolejnosc2 = ocen(start, "[...document.querySelectorAll('#kafle-moje .kafel .nazwa')]"
                             ".map(w => w.textContent).join('|')")
    sprawdz('przeciagniecie zmienia kolejnosc kafli', kolejnosc != kolejnosc2,
            '%s -> %s' % (kolejnosc, kolejnosc2))
    sprawdz('przeciagniecie nie gubi kafla',
            len(str(kolejnosc).split('|')) == len(str(kolejnosc2).split('|')), kolejnosc2)
    ocen(start, "(async () => {"
                " const b = [...document.querySelectorAll('#kafle-moje .moj')]"
                "   .find(m => m.querySelector('.kafel').title === 'https://druga.test');"
                " b.querySelector('.zdejmij').click();"
                " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.5)

    ocen(start, "(async () => {"
                " const b = [...document.querySelectorAll('#kafle-moje .moj')]"
                "   .find(m => m.querySelector('.kafel').title === 'https://przyklad.test');"
                " b.querySelector('.zdejmij').click();"
                " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.6)
    ile2 = ocen(start, "document.querySelectorAll('#kafle-moje .moj').length")
    sprawdz('zdjecie kafla usuwa go z pulpitu', ile2 == ile0, '%s -> %s' % (ile1, ile2))
    sprawdz('zdjety kafel znika z personalizacji',
            ocen(start, "window.lynxWewnetrzne.kontaAktywne()"
                        ".then(k => !k.personalizacja.pulpit.kafle.some(p => p.nazwa === 'Proba kafla'))") is True)

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
