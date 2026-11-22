#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Otwieranie pliku z dysku w karcie: droga upuszczenia i odsiew zlych sciezek."""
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


def main():
    katalog = tempfile.mkdtemp(prefix='lynx-plik-')
    sciezka = os.path.join(katalog, 'proba.html')
    with open(sciezka, 'w', encoding='utf-8') as f:
        f.write('<!doctype html><title>Plik z dysku</title><p>tresc pliku</p>')
    # Przegladarka moze chodzic na innym koncie niz test (repo nalezy do
    # ubuntu, sesja do danaco-root), wiec plik proby musi byc czytelny dla niej.
    os.chmod(katalog, 0o755)
    os.chmod(sciezka, 0o644)

    ui = polacz(cel('ui/index.html'))
    przed = ocen(ui, "document.querySelectorAll('#lista-kart .karta').length")

    wynik = ocen(ui, "window.lynx.otworzSciezke('%s').then(w => JSON.stringify(w))" % sciezka)
    sprawdz('plik z dysku otwiera sie w karcie', '"ok":true' in str(wynik), wynik)
    sprawdz('adres karty ma schemat file://', 'file://' in str(wynik), wynik)

    for _ in range(12):
        time.sleep(0.4)
        po = ocen(ui, "document.querySelectorAll('#lista-kart .karta').length")
        if po and przed and po > przed:
            break
    sprawdz('karta doszla do paska', bool(po and przed and po > przed), (przed, po))

    brak = ocen(ui, "window.lynx.otworzSciezke('%s').then(w => JSON.stringify(w))"
                % os.path.join(katalog, 'nie-ma-mnie.html'))
    sprawdz('nieistniejaca sciezka jest odrzucana', '"ok":false' in str(brak), brak)

    katalogowa = ocen(ui, "window.lynx.otworzSciezke('%s').then(w => JSON.stringify(w))" % katalog)
    sprawdz('katalog nie trafia do karty', '"ok":false' in str(katalogowa), katalogowa)

    pusta = ocen(ui, "window.lynx.otworzSciezke('').then(w => JSON.stringify(w))")
    sprawdz('pusta sciezka jest odrzucana', '"ok":false' in str(pusta), pusta)

    # Sprzatanie: karta z plikiem i katalog proby.
    sprawdz('tytul karty pochodzi z pliku',
            'Plik z dysku' in str(ocen(ui, "document.getElementById('lista-kart').textContent")),
            ocen(ui, "document.getElementById('lista-kart').textContent"))
    ocen(ui, "window.lynx.zamknijKarte(Number([...document.querySelectorAll('#lista-kart .karta')]"
             ".pop().dataset.id))")
    shutil.rmtree(katalog, ignore_errors=True)
    return podsumuj()


if __name__ == '__main__':
    sys.exit(main())
