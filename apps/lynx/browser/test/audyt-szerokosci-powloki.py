#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt szerokosci powloki na waskim oknie.

Pasek gorny, omniboks i wstazka narzedzi maja sie miescic takze wtedy, gdy
okno stoi na polowie ekranu. Audyt zweza widok powloki do 700 px i melduje
elementy, ktore wychodza poza obszar.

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


SZEROKOSC = 700
WYSOKOSC = 800
LUZ = 4

# Stany powloki, w ktorych mierzymy szerokosc.
STANY = [
    ('pasek w spoczynku', 'true'),
    # Gestosc zwarta i kolumna kart to inne uklady paska; przy waskim oknie
    # licza sie tak samo jak stan domyslny.
    ('gestosc zwarta', "(document.documentElement.dataset.gestosc = 'zwarta', true)"),
    ('pasek kart pionowo', "(document.documentElement.dataset.karty = 'pionowo', true)"),
    ('panel Danaco AI', 'window.lynx.panel(true)'),
    ('dok konsoli', 'window.lynx.konsola.panel(true)'),
]
ZAMKNIJ = ("window.lynx.panel(false); window.lynx.konsola.panel(false);"
           " document.documentElement.dataset.gestosc = 'zwykla';"
           " document.documentElement.dataset.karty = 'poziomo'; true")


def polecenie(p, metoda, parametry):
    licznik[0] += 1
    ident = licznik[0]
    p.wyslij_json({'id': ident, 'method': metoda, 'params': parametry})
    while True:
        r = p.odbierz_json()
        if r is None or r.get('id') == ident:
            return r


POMIAR = r"""(() => {
  const d = document.documentElement;
  const winni = [...document.querySelectorAll('body *')].filter((w) => {
    const st = getComputedStyle(w);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    if (st.overflowX === 'auto' || st.overflowX === 'scroll') return false;
    if (!w.getClientRects().length) return false;
    return w.getBoundingClientRect().right > d.clientWidth + LUZ_JS;
  }).slice(0, 4).map((w) => (w.id ? '#' + w.id : w.tagName.toLowerCase())
    + (w.className && typeof w.className === 'string'
       ? '.' + w.className.trim().split(/[ ]+/)[0] : ''));
  return JSON.stringify({ szerokosc: d.clientWidth, przewijanie: d.scrollWidth, winni });
})()"""


def main():
    powloka = polacz(cel('ui/index.html'))
    polecenie(powloka, 'Emulation.setDeviceMetricsOverride', {
        'width': SZEROKOSC, 'height': WYSOKOSC, 'deviceScaleFactor': 1, 'mobile': False})
    time.sleep(0.8)

    uwagi = []
    for nazwa, otworz in STANY:
        ocen(powloka, otworz)
        time.sleep(0.8)
        raport = ocen(powloka, POMIAR.replace('LUZ_JS', str(LUZ)))
        ocen(powloka, ZAMKNIJ)
        time.sleep(0.4)
        if isinstance(raport, dict) or raport is None:
            uwagi.append((nazwa, 'pomiar nieudany'))
            print('  BLAD  %-20s pomiar nieudany' % nazwa)
            continue
        d = json.loads(raport)
        nadmiar = d['przewijanie'] - d['szerokosc']
        if nadmiar > LUZ:
            uwagi.append((nazwa, 'wystaje o %d px: %s' % (nadmiar, ', '.join(d['winni']) or '?')))
            print('  BLAD  %-20s wystaje o %d px (%s)'
                  % (nazwa, nadmiar, ', '.join(d['winni']) or '?'))
        else:
            print('  OK    %-20s %d px bez przewijania w poziomie' % (nazwa, d['szerokosc']))

    polecenie(powloka, 'Emulation.clearDeviceMetricsOverride', {})
    print('\nZbadane stany: %d, uwagi: %d' % (len(STANY), len(uwagi)))
    for nazwa, powod in uwagi:
        print('  - %s: %s' % (nazwa, powod))
    return 1 if uwagi else 0


if __name__ == '__main__':
    sys.exit(main())
