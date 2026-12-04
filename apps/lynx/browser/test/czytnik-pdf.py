#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Czytnik PDF w karcie: pismo w PDF ma sie otworzyc, a nie pojsc do pobran."""
import os
import sys
import shutil
import tempfile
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


# Najmniejszy poprawny PDF: jedna pusta strona. Wystarczy, zeby Chromium
# uruchomil swoj czytnik - tresci i tak nie sprawdzamy.
PDF = (b"%PDF-1.4\n"
       b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
       b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
       b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n"
       b"trailer<</Root 1 0 R>>\n%%EOF\n")


def main():
    katalog = tempfile.mkdtemp(prefix='lynx-pdf-')
    sciezka = os.path.join(katalog, 'pismo.pdf')
    with open(sciezka, 'wb') as f:
        f.write(PDF)
    os.chmod(katalog, 0o755)
    os.chmod(sciezka, 0o644)

    ui = polacz(cel('ui/index.html'))
    wynik = ocen(ui, "window.lynx.otworzSciezke('%s').then(w => JSON.stringify(w))" % sciezka)
    sprawdz('PDF otwiera sie w karcie', '"ok":true' in str(wynik), wynik)

    # Karta z PDF ma wlasny cel debugowania: czytnik Chromium to osobny dokument.
    adres = None
    for _ in range(15):
        time.sleep(0.5)
        try:
            adres = cel('pismo.pdf')
        except SystemExit:
            adres = None
        if adres:
            break
    sprawdz('czytnik PDF ma wlasny cel debugowania', bool(adres), adres)

    if adres:
        # Czytnik sklada sie z kilku dokumentow i chwile po otwarciu celem
        # bywa jeszcze pusty wrapper - stad odpytywanie w petli.
        rodzaj = ''
        for _ in range(10):
            p = polacz(adres)
            rodzaj = ocen(p, "document.contentType + ' ' + [...document.querySelectorAll('embed')]"
                             ".map(e => e.type).join(' ') + ' ' + location.href")
            p.zamknij()
            if 'pdf' in str(rodzaj).lower():
                break
            time.sleep(0.5)
        sprawdz('dokument karty to application/pdf', 'pdf' in str(rodzaj).lower(), rodzaj)

    pobrane = ocen(ui, "window.lynx.listaPobieran()"
                       ".then(s => s.filter(x => (x.nazwa || '').endsWith('.pdf')).length)")
    sprawdz('PDF nie poszedl do pobran', pobrane == 0, pobrane)

    ocen(ui, "window.lynx.zamknijKarte(Number([...document.querySelectorAll('#lista-kart .karta')]"
             ".pop().dataset.id))")
    shutil.rmtree(katalog, ignore_errors=True)
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
