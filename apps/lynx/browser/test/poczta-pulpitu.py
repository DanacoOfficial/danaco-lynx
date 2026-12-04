#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Podglad skrzynki na pulpicie: naglowki wiadomosci i wejscie w wiadomosc."""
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
    'nieprzeczytane': 3,
    'tytul': 'Skrzynka proby',
    'skrzynka': 'https://mail.danaco-core.pl/',
    'wiadomosci': [
        {'nadawca': 'kancelaria@danaco-group.pl', 'temat': 'Umowa do podpisu',
         'data': '17.09', 'nieprzeczytana': True,
         'adres': 'https://mail.danaco-core.pl/wiadomosc/1'},
        {'nadawca': 'rdzen@danaco-core.pl', 'temat': 'Raport nocny',
         'data': '17.09', 'nieprzeczytana': False,
         'adres': 'javascript:alert(1)'},
    ],
}


# Kolejne odpytanie zrodla ma pokazac nowy stan skrzynki - inaczej nie widac,
# czy przycisk naprawde pyta, czy tylko przerysowuje to samo.
zapytania = [0]


class Obsluga(BaseHTTPRequestHandler):
    def do_GET(self):
        zapytania[0] += 1
        odpowiedz = dict(ODPOWIEDZ)
        if zapytania[0] > 1:
            odpowiedz['nieprzeczytane'] = 7
        tresc = json.dumps(odpowiedz).encode('utf-8')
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
    zrodlo = 'http://127.0.0.1:%d/poczta.json' % serwer.server_address[1]

    ui = polacz(cel('ui/index.html'))
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    time.sleep(1.8)
    start = polacz(cel('lynx://start'))

    ocen(start, "window.lynxWewnetrzne.kontaAktywne().then(k =>"
                " window.lynxWewnetrzne.kontaZmien(k.id,"
                " { personalizacja: { pulpit: { zrodloPoczty: '%s' } } }))" % zrodlo)
    ocen(ui, "window.lynx.odswiez()")
    time.sleep(2.5)
    start = polacz(cel('lynx://start'))
    time.sleep(1.5)

    sprawdz('kafel skrzynki liczy nieprzeczytane',
            '3 nieprzeczytanych' in str(ocen(start, "document.querySelector('.widzet .glowna')"
                                                   " && document.body.textContent")))
    sprawdz('podglad pokazuje naglowki wiadomosci',
            ocen(start, "document.querySelectorAll('.wiadomosc').length") == 2)
    sprawdz('wiadomosc z adresem jest przyciskiem',
            ocen(start, "[...document.querySelectorAll('.wiadomosc')]"
                        ".filter(w => w.tagName === 'BUTTON').length") == 1)
    sprawdz('adres spoza http(s) nie robi przycisku',
            ocen(start, "[...document.querySelectorAll('.wiadomosc')]"
                        ".some(w => (w.title || '').startsWith('javascript:'))") is False)
    sprawdz('przycisk wiadomosci niesie jej adres',
            ocen(start, "document.querySelector('button.wiadomosc').title")
            == 'https://mail.danaco-core.pl/wiadomosc/1')
    sprawdz('nieprzeczytana ma wyroznienie',
            ocen(start, "document.querySelectorAll('.wiadomosc.nowa').length") == 1)

    sprawdz('kafel ma przycisk odswiezenia skrzynki',
            ocen(start, "!!document.querySelector('.odswiez-skrzynke')") is True)
    ocen(start, "document.querySelector('.odswiez-skrzynke').click()")
    for _ in range(10):
        time.sleep(0.4)
        if '7 nieprzeczytanych' in str(ocen(start, "document.querySelector('.odswiez-skrzynke').closest('.widzet').querySelector('.glowna').textContent")):
            break
    sprawdz('odswiezenie pyta zrodlo jeszcze raz',
            '7 nieprzeczytanych' in str(ocen(start, "document.querySelector('.odswiez-skrzynke').closest('.widzet').querySelector('.glowna').textContent")),
            ocen(start, "document.querySelector('.odswiez-skrzynke').closest('.widzet').querySelector('.glowna').textContent"))
    sprawdz('odswiezenie nie mnozy naglowkow',
            ocen(start, "document.querySelectorAll('.wiadomosc').length") == 2)

    ocen(start, "window.lynxWewnetrzne.kontaAktywne().then(k =>"
                " window.lynxWewnetrzne.kontaZmien(k.id,"
                " { personalizacja: { pulpit: { zrodloPoczty: '' } } }))")
    serwer.shutdown()
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
