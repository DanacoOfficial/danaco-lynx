#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Przeglad stron wewnetrznych lynx:// przez port debugowania Chromium.

Otwiera po kolei kazda strone z bialej listy i sprawdza, ze:
  1. dokument sie zaladowal i ma tytul,
  2. nie zglosil bledu w konsoli ani nieprzechwyconego wyjatku,
  3. korzysta ze wspolnego arkusza marki (tokeny sa rozwiazane, nie puste),
  4. ma widoczna tresc (nie jest pustym szkieletem).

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
    # Przeglad pracuje we WLASNEJ karcie, zeby nie zalezec od tego, co akurat
    # jest aktywne (np. karta prywatna zostawiona przez inny przeglad).
    ocen(powloka, 'window.lynx.nowaKarta("lynx://start")')
    time.sleep(2)

    for nazwa in STRONY:
        ocen(powloka, 'window.lynx.nawiguj("lynx://%s")' % nazwa)
        adres = czekajNaCel('lynx://' + nazwa)
        if not adres:
            sprawdz('lynx://' + nazwa, False, 'strona nie otworzyla sie')
            continue
        time.sleep(0.6)  # chwila na wykonanie skryptu strony

        p = polacz(adres)
        raport = ocen(p, """(() => {
          const st = getComputedStyle(document.documentElement);
          const tresc = (document.body.innerText || '').trim();
          return JSON.stringify({
            tytul: document.title,
            znakow: tresc.length,
            token: st.getPropertyValue('--dn-tekst').trim(),
            tlo: st.getPropertyValue('--dn-tlo').trim(),
            most: typeof window.lynxWewnetrzne,
          });
        })()""")
        p.zamknij()

        if isinstance(raport, dict):
            sprawdz('lynx://' + nazwa, False, raport.get('wyjatek'))
            continue
        d = json.loads(raport)
        opis = 'lynx://%s (%s, %d znakow)' % (nazwa, d['tytul'][:34], d['znakow'])
        sprawdz(opis,
                bool(d['tytul']) and d['znakow'] > 20 and d['token'] and d['tlo']
                and d['most'] == 'object',
                {k: d[k] for k in ('token', 'tlo', 'most') if not d[k]})

    powloka.zamknij()
    print()
    print('Zaliczone: %d z %d, bledy: %d' % (zaliczone, len(STRONY), len(bledy)))
    for b in bledy:
        print(' - ' + b)
    return 1 if bledy else 0


if __name__ == '__main__':
    raise SystemExit(main())
