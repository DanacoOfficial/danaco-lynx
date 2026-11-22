#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zapis rozmowy Danaco AI jako notatki w notatniku."""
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
    ocen(ui, "window.lynx.panel ? window.lynx.panel(true) : null")
    time.sleep(0.6)

    sprawdz('panel AI ma przycisk zapisu do notatnika',
            ocen(ui, "!!document.getElementById('ai-do-notatki')") is True)

    # Pusta rozmowa: przycisk melduje, ze nie ma czego zapisac.
    ocen(ui, "(async () => { document.getElementById('ai-nowa-rozmowa').click();"
             " await new Promise(r => setTimeout(r, 600)); })()")
    ocen(ui, "(async () => { document.getElementById('ai-do-notatki').click();"
             " await new Promise(r => setTimeout(r, 700)); })()")
    sprawdz('pusta rozmowa nie robi notatki',
            'nie ma czego zapisać' in str(ocen(ui, "document.getElementById('ai-historia').textContent")))

    przed = ocen(ui, "window.lynx.notatki.lista('').then(l => l.length)")
    # Podstawiamy wypowiedzi wprost w watku panelu - rdzen AI nie jest tu badany.
    ocen(ui, "(async () => {"
             " const p = window.lynxPanelAI;"
             " p._dopisz(p.torBiezacy, { rola: 'operator', tekst: 'Pytanie proby', czas: Date.now() });"
             " p._dopisz(p.torBiezacy, { rola: 'asystent', tekst: 'Odpowiedz proby', czas: Date.now() });"
             " await new Promise(r => setTimeout(r, 300)); })()")
    ocen(ui, "(async () => { document.getElementById('ai-do-notatki').click();"
             " await new Promise(r => setTimeout(r, 900)); })()")
    time.sleep(0.6)
    po = ocen(ui, "window.lynx.notatki.lista('').then(l => l.length)")
    sprawdz('rozmowa trafia do notatnika', isinstance(po, int) and po == przed + 1,
            '%s -> %s' % (przed, po))

    tresc = ocen(ui, "window.lynx.notatki.lista('Pytanie proby')"
                     ".then(l => l.length ? l[0].tresc : '')")
    sprawdz('notatka niesie obie wypowiedzi',
            'Operator: Pytanie proby' in str(tresc) and 'Danaco AI: Odpowiedz proby' in str(tresc), tresc)
    etykiety = ocen(ui, "window.lynx.notatki.lista('Pytanie proby')"
                        ".then(l => l.length ? (l[0].etykiety || []).join(',') : '')")
    sprawdz('notatka ma etykiete danaco-ai', 'danaco-ai' in str(etykiety), etykiety)
    sprawdz('panel melduje zapis',
            'zapisana w notatniku' in str(ocen(ui, "document.getElementById('ai-historia').textContent")))

    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
