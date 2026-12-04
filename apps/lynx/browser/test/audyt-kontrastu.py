#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt kontrastu powloki Danaco Lynx wzgledem progu WCAG 2.1 AA.

Mierzy realnie wyliczone barwy w dzialajacej przegladarce, w obu motywach.
Tlo sklada przez wszystkie warstwy - polprzezroczysta warstwa miesza sie z tym,
co pod nia, wiec wziecie jej jako ostatecznej zanizalo wynik. Uwzglednia tez
opacity elementu. Elementy wylaczone pomija: WCAG 1.4.3 nie obejmuje formantow
nieaktywnych.

Wymaga przegladarki z --remote-debugging-port=9222
(inny port: zmienna LYNX_PORT).
"""
import json, socket, sys, urllib.request
sys.path.insert(0, __import__('os').environ.get('LYNX_AI_KATALOG') or __import__('os').path.normpath(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol

# Port debugowania z LYNX_PORT - pozwala mierzyc zbudowany pakiet
# obok instancji deweloperskiej, bez dwoch kopii skryptu.
PORT = __import__('os').environ.get('LYNX_PORT', '9222')

def cel(fragment):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT)):
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    raise SystemExit('brak celu ' + fragment)

def polacz(url):
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=60)
    st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + PORT, url.split(PORT, 1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)

licznik = [100]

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
                raise SystemExit('blad w przegladarce: ' + str(wynik['exceptionDetails'])[:300])
            return wynik.get('result', {}).get('value')

POMIAR = r'''(async () => {
  const lum = (c) => {
    const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const skl = (s) => {
    const n = (s.match(/[\d.]+/g) || ['0', '0', '0']).map(Number);
    return { rgb: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 };
  };
  const tlo = (el) => {
    const warstwy = [];
    for (let e = el; e; e = e.parentElement) {
      const b = skl(getComputedStyle(e).backgroundColor);
      if (b.a > 0) warstwy.push(b);
      if (b.a === 1) break;
    }
    let out = warstwy.length ? warstwy[warstwy.length - 1].rgb : [255, 255, 255];
    for (let i = warstwy.length - 2; i >= 0; i--) {
      const w = warstwy[i];
      out = out.map((v, j) => w.a * w.rgb[j] + (1 - w.a) * v);
    }
    return out;
  };
  const stos = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    const [j, c] = l1 > l2 ? [l1, l2] : [l2, l1];
    return (j + 0.05) / (c + 0.05);
  };
  const CELE = ['#pole-adresu', '#przycisk-menu', '#przycisk-ai', '#klodka',
    '#przycisk-odswiez', '#przycisk-start', '#przycisk-znajdz', '#przycisk-tarcza',
    '.od-uzytkownika .czas', '.od-rdzenia .czas', '.konto-tor.aktywny',
    '.konto-tor:not(.aktywny)', '#ai-pole', '#ai-wyslij', '#ai-stan',
    '#ai-narzedzia button', '.karta .tytul', '.karta.aktywna .tytul',
    '.ai-wprowadzenie .opis', '.ai-wprowadzenie .nazwa', '.odznaka'];
  const badaj = () => {
    const out = [];
    for (const sel of CELE) {
      const el = document.querySelector(sel);
      if (!el || el.disabled) continue;
      const st = getComputedStyle(el);
      const px = parseFloat(st.fontSize);
      const duzy = px >= 24 || (px >= 18.66 && parseInt(st.fontWeight, 10) >= 700);
      const o = parseFloat(st.opacity) || 1;
      const t = tlo(el);
      const kol = skl(st.color).rgb.map((v, i) => o * v + (1 - o) * t[i]);
      out.push([sel, Math.round(stos(kol, t) * 100) / 100, px, duzy ? 3 : 4.5]);
    }
    return out;
  };
  document.getElementById('przycisk-ai').click();
  await new Promise((r) => setTimeout(r, 2500));
  await window.lynx.zapiszUstawienia({ motyw: 'ciemny' });
  await new Promise((r) => setTimeout(r, 900));
  const ciemny = badaj();
  await window.lynx.zapiszUstawienia({ motyw: 'jasny' });
  await new Promise((r) => setTimeout(r, 900));
  const jasny = badaj();
  await window.lynx.zapiszUstawienia({ motyw: 'ciemny' });
  return JSON.stringify({ ciemny, jasny });
})()'''

p = polacz(cel('ui/index.html'))
dane = json.loads(ocen(p, POMIAR))

bledy = 0
zbadane = 0
for motyw in ('ciemny', 'jasny'):
    print('Motyw %s' % motyw)
    for sel, stosunek, px, prog in dane[motyw]:
        zbadane += 1
        if stosunek < prog:
            bledy += 1
            print('  BLAD %-34s %.2f (prog %.1f, %.0fpx)' % (sel, stosunek, prog, px))
        else:
            print('  OK   %-34s %.2f (prog %.1f)' % (sel, stosunek, prog))

print('\nZbadane: %d, ponizej progu: %d' % (zbadane, bledy))
sys.exit(1 if bledy else 0)
