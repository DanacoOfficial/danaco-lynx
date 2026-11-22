#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt regul fokusu na stronach lynx://.

Formant, po ktorym da sie chodzic klawiatura, ma pokazac, gdzie stoi fokus.
Programowy focus() nie wlacza w Chromium :focus-visible, wiec audyt czyta
selektory fokusu z arkuszy strony i sprawdza, czy pasuje do nich kazdy
widoczny formant.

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


POMIAR = r"""(() => {
  const WYBOR = 'a[href], button, input, select, textarea, [tabindex]';
  const widoczny = (el) => {
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none'
      && parseFloat(st.opacity) > 0 && el.getClientRects().length > 0;
  };
  const opis = (el) => (el.id ? '#' + el.id : el.tagName.toLowerCase())
    + (el.className && typeof el.className === 'string'
       ? '.' + el.className.trim().split(/[ ]+/)[0] : '');

  // Programowy focus() nie wlacza w Chromium :focus-visible, wiec zamiast
  // mierzyc wyglad, sprawdzamy, czy formant w ogole ma regule fokusu:
  // zbieramy selektory z arkuszy i zdejmujemy z nich pseudoklase.
  const selektory = [];
  // Regula pisana samą pseudoklasa (`:focus-visible { ... }`) obejmuje
  // wszystko - wtedy nie ma czego dopasowywac.
  let powszechna = false;
  for (const arkusz of document.styleSheets) {
    let reguly = [];
    try { reguly = arkusz.cssRules || []; } catch (e) { continue; }
    for (const r of reguly) {
      const lista = r.selectorText ? [r] : (r.cssRules ? [...r.cssRules] : []);
      for (const x of lista) {
        if (!x.selectorText || !/:focus/.test(x.selectorText)) continue;
        for (const czesc of x.selectorText.split(',')) {
          if (!/:focus/.test(czesc)) continue;
          const goly = czesc.replace(/:focus-visible|:focus-within|:focus/g, '').trim();
          if (goly) selektory.push(goly);
          else powszechna = true;
        }
      }
    }
  }

  const nieme = [];
  let zbadane = 0;
  for (const el of document.querySelectorAll(WYBOR)) {
    if (!widoczny(el) || el.disabled || el.tabIndex < 0) continue;
    zbadane += 1;
    const ma = powszechna || selektory.some((sel) => {
      try { return el.matches(sel); } catch (e) { return false; }
    });
    if (!ma) nieme.push(opis(el));
  }
  return JSON.stringify({ zbadane, regul: selektory.length, powszechna,
    nieme: nieme.slice(0, 8), ile: nieme.length });
})()"""


def main():
    powloka = polacz(cel('ui/index.html'))
    ocen(powloka, 'window.lynx.nowaKarta("lynx://start")')
    time.sleep(2)

    razem = 0
    uwagi = []
    for nazwa in STRONY:
        ocen(powloka, 'window.lynx.nawiguj("lynx://%s")' % nazwa)
        adres = czekajNaCel('lynx://' + nazwa)
        if not adres:
            uwagi.append((nazwa, 'strona nie otworzyla sie'))
            print('  BLAD  %-18s strona nie otworzyla sie' % nazwa)
            continue
        time.sleep(0.9)

        p = polacz(adres)
        raport = ocen(p, POMIAR)
        p.zamknij()

        if isinstance(raport, dict) or raport is None:
            uwagi.append((nazwa, 'pomiar nieudany'))
            print('  BLAD  %-18s pomiar nieudany' % nazwa)
            continue
        d = json.loads(raport)
        razem += d['zbadane']
        if d['ile']:
            uwagi.append((nazwa, '%d bez reguly fokusu: %s' % (d['ile'], ', '.join(d['nieme']))))
            print('  BLAD  %-18s %d bez reguly fokusu (%s)'
                  % (nazwa, d['ile'], ', '.join(d['nieme'])))
        else:
            print('  OK    %-18s %d formantow ma regule fokusu' % (nazwa, d['zbadane']))

    print('\nZbadane formanty: %d, uwagi: %d' % (razem, len(uwagi)))
    for nazwa, powod in uwagi:
        print('  - %s: %s' % (nazwa, powod))
    return 1 if uwagi else 0


if __name__ == '__main__':
    sys.exit(main())
