#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Kafel kalendarza na pulpicie: wydarzenia z wlasnego zrodla JSON."""
import os
import sys
import time

import json
import socket
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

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


ODPOWIEDZ = {
    'tytul': 'Kalendarz proby',
    'kalendarz': 'https://kalendarz.danaco-core.pl/',
    'wydarzenia': [
        {'kiedy': '18.09 09:00', 'tytul': 'Rada nadzorcza', 'miejsce': 'Sala A',
         'adres': 'https://kalendarz.danaco-core.pl/wydarzenie/1'},
        {'kiedy': '18.09 14:00', 'tytul': 'Przegląd wydania',
         'adres': 'javascript:alert(1)'},
    ],
}


class Obsluga(BaseHTTPRequestHandler):
    def do_GET(self):
        tresc = json.dumps(ODPOWIEDZ).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(tresc)))
        self.end_headers()
        self.wfile.write(tresc)

    def log_message(self, *_a):
        pass


def main():
    serwer = HTTPServer(('127.0.0.1', 0), Obsluga)
    threading.Thread(target=serwer.serve_forever, daemon=True).start()
    zrodlo = 'http://127.0.0.1:%d/kalendarz.json' % serwer.server_address[1]

    ui = polacz(cel('ui/index.html'))
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    time.sleep(1.8)
    start = polacz(cel('lynx://start'))
    ocen(start, "window.lynxWewnetrzne.kontaAktywne().then(k =>"
                " window.lynxWewnetrzne.kontaZmien(k.id,"
                " { personalizacja: { pulpit: { zrodloKalendarza: '%s' } } }))" % zrodlo)
    ocen(ui, "window.lynx.odswiez()")
    time.sleep(2.5)
    start = polacz(cel('lynx://start'))
    time.sleep(1.5)

    sprawdz('kafel kalendarza liczy wydarzenia',
            '2 wydarzeń' in str(ocen(start, "document.body.textContent")))
    sprawdz('kafel pokazuje tytul wydarzenia',
            'Rada nadzorcza' in str(ocen(start, "document.body.textContent")))
    sprawdz('wydarzenie z adresem jest przyciskiem',
            ocen(start, "[...document.querySelectorAll('.wiadomosc')]"
                        ".filter(w => w.tagName === 'BUTTON'"
                        " && (w.title || '').includes('kalendarz.danaco-core.pl')).length") == 1)
    sprawdz('adres spoza http(s) nie robi przycisku',
            ocen(start, "[...document.querySelectorAll('.wiadomosc')]"
                        ".some(w => (w.title || '').startsWith('javascript:'))") is False)
    sprawdz('miejsce stoi obok godziny',
            'Sala A' in str(ocen(start, "document.body.textContent")))

    ocen(start, "window.lynxWewnetrzne.kontaAktywne().then(k =>"
                " window.lynxWewnetrzne.kontaZmien(k.id,"
                " { personalizacja: { pulpit: { zrodloKalendarza: '' } } }))")
    serwer.shutdown()
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
