#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt stanow pustych stron lynx://.

Strona bez danych ma powiedziec, ze danych nie ma - a nie zostac na napisie
"Wczytywanie..." albo na pustym szkielecie. Audyt otwiera kazda strone,
daje jej sekunde na wykonanie skryptu i melduje kazda, ktora po tym czasie
nadal wisi na wczytywaniu albo nie ma zadnej widocznej tresci.

Uruchamiany przy dzialajacej przegladarce z --remote-debugging-port=9222
(inny port: zmienna LYNX_PORT).
"""
import json
import socket
import sys
import time
import urllib.request

sys.path.insert(0, __import__('os').environ.get('LYNX_AI_KATALOG') or __import__('os').path.normpath(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol  # noqa: E402

# Port debugowania z LYNX_PORT - pozwala mierzyc zbudowany pakiet
# obok instancji deweloperskiej, bez dwoch kopii skryptu.
PORT = __import__('os').environ.get('LYNX_PORT', '9222')

STRONY = [
    'start', 'historia', 'zakladki', 'pobierania', 'certyfikaty', 'ustawienia',
    'rozszerzenia', 'hasla', 'czytnik', 'notatki', 'zrzuty', 'przestrzenie',
    'uprawnienia', 'dane-witryn', 'zadania', 'ai', 'tarcza', 'skroty',
    'informacje', 'aplikacje', 'danaco', 'konta',
    'ostrzezenie-cert',
]

# Ponizej tego progu strona jest pustym szkieletem, nie stanem pustym.
PROG_TRESCI = 40

licznik = [500]
zaliczone = 0
bledy = []


def cel(fragment):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT)):
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    return None


def polacz(url):
    sciezka = url.split(PORT, 1)[1]
    # Limit czasu gniazda musi przykryc najdluzsze sprawdzenie (usypianie karty
    # z oczekiwaniem na wczytanie strony); przy 15 s polaczenie sie rwalo,
    # a kolejne sprawdzenia zglaszaly falszywe bledy.
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=120)
    st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + PORT, sciezka)
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)


def ocen(p, wyrazenie):
    licznik[0] += 1
    ident = licznik[0]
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
                return {'wyjatek': str(wynik['exceptionDetails'])[:160]}
            return wynik.get('result', {}).get('value')


def sprawdz(nazwa, warunek, szczegol=''):
    global zaliczone
    if warunek:
        zaliczone += 1
    else:
        bledy.append(nazwa + ' ' + str(szczegol))
    print(('  OK   ' if warunek else '  BLAD ') + nazwa
          + ('' if warunek else ' ' + str(szczegol)))


def czekajNaCel(fragment, sekund=12):
    """Czeka na pojawienie sie celu. Staly odstep bywal za krotki przy wielu
    otwartych kartach - wtedy przeglad zglaszal falszywe bledy."""
    koniec = time.time() + sekund
    while time.time() < koniec:
        adres = cel(fragment)
        if adres:
            return adres
        time.sleep(0.4)
    return None


def main():
    powloka = polacz(cel('ui/index.html'))
    ocen(powloka, 'window.lynx.nowaKarta("lynx://start")')
    time.sleep(2)

    uwagi = []
    for nazwa in STRONY:
        ocen(powloka, 'window.lynx.nawiguj("lynx://%s")' % nazwa)
        adres = czekajNaCel('lynx://' + nazwa)
        if not adres:
            uwagi.append((nazwa, 'strona nie otworzyla sie'))
            print('  BLAD  %-18s strona nie otworzyla sie' % nazwa)
            continue
        # Skrypty stron czytaja dane przez most, wiec sam DOMContentLoaded
        # nie wystarcza - dajemy sekunde na odpowiedz procesu glownego.
        time.sleep(1.2)

        p = polacz(adres)
        raport = ocen(p, """(() => {
          const widoczny = (w) => {
            if (!w) return false;
            const st = getComputedStyle(w);
            return st.display !== 'none' && st.visibility !== 'hidden' && w.offsetParent !== null;
          };
          const wczytywanie = [...document.querySelectorAll('.pusto, .ladowanie')]
            .filter((w) => widoczny(w) && /Wczytywanie/i.test(w.textContent || '')).length;
          const tresc = (document.body.innerText || '').replace(/\\s+/g, ' ').trim();
          return JSON.stringify({ wczytywanie, znakow: tresc.length });
        })()""")
        p.zamknij()

        if isinstance(raport, dict):
            uwagi.append((nazwa, raport.get('wyjatek')))
            print('  BLAD  %-18s %s' % (nazwa, raport.get('wyjatek')))
            continue
        d = json.loads(raport)
        if d['wczytywanie']:
            uwagi.append((nazwa, 'wisi na napisie "Wczytywanie..."'))
            print('  BLAD  %-18s wisi na napisie "Wczytywanie..."' % nazwa)
        elif d['znakow'] < PROG_TRESCI:
            uwagi.append((nazwa, 'tresc ma %d znakow' % d['znakow']))
            print('  BLAD  %-18s tresc ma tylko %d znakow' % (nazwa, d['znakow']))
        else:
            print('  OK    %-18s %d znakow' % (nazwa, d['znakow']))

    print('\nZbadane strony: %d, uwagi: %d' % (len(STRONY), len(uwagi)))
    for nazwa, powod in uwagi:
        print('  - %s: %s' % (nazwa, powod))
    return 1 if uwagi else 0


if __name__ == '__main__':
    sys.exit(main())
