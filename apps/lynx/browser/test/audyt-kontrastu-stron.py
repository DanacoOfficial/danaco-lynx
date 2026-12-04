#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt kontrastu stron wewnetrznych lynx:// wzgledem progu WCAG 2.1 AA.

Uzupelnia audyt-kontrastu.py, ktory mierzy sama powloke. Otwiera po kolei
kazda strone z bialej listy i bada kazdy wezel niosacy wlasny tekst: sklada
tlo przez wszystkie warstwy, uwzglednia opacity, pomija formanty wylaczone
(WCAG 1.4.3 ich nie obejmuje) oraz tekst niewidoczny. Bada oba motywy.

Wymaga przegladarki z --remote-debugging-port=9222
(inny port: zmienna LYNX_PORT).
"""
import json, socket, sys, time, urllib.request
sys.path.insert(0, __import__('os').environ.get('LYNX_AI_KATALOG') or __import__('os').path.normpath(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol

# Port debugowania z LYNX_PORT - pozwala mierzyc zbudowany pakiet
# obok instancji deweloperskiej, bez dwoch kopii skryptu.
PORT = __import__('os').environ.get('LYNX_PORT', '9222')

STRONY = ['start', 'historia', 'zakladki', 'pobierania', 'certyfikaty', 'ustawienia',
          'rozszerzenia', 'hasla', 'czytnik', 'notatki', 'zrzuty', 'przestrzenie',
          'uprawnienia', 'dane-witryn', 'zadania', 'ai', 'tarcza', 'skroty',
          'informacje', 'aplikacje', 'danaco', 'konta', 'ostrzezenie-cert']


def cele():
    return json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT))


def cel(fragment):
    for t in cele():
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    return None


def polacz(url, limit=20):
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=limit)
    st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + PORT, url.split(PORT, 1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)


licznik = [100]


def ocen(p, wyrazenie, limit=30):
    licznik[0] += 1
    ident = licznik[0]
    p.wyslij_json({'id': ident, 'method': 'Runtime.evaluate',
                   'params': {'expression': wyrazenie, 'awaitPromise': True,
                              'returnByValue': True}})
    koniec = time.time() + limit
    while time.time() < koniec:
        r = p.odbierz_json()
        if r is None:
            return None
        if r.get('id') == ident:
            w = r.get('result', {})
            if 'exceptionDetails' in w:
                return {'blad': str(w['exceptionDetails'])[:200]}
            return w.get('result', {}).get('value')
    return None


GOTOWOSC = r'''(async () => {
  if (document.readyState !== 'complete') {
    await new Promise((r) => window.addEventListener('load', r, { once: true }));
  }
  // Dwie klatki: pierwsza konczy uklad, druga daje skryptowi strony szanse
  // dopisac tresc pobrana z mostu.
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await new Promise((r) => setTimeout(r, 600));
  return document.querySelectorAll('body *').length;
})()'''

POMIAR = r'''(() => {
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
  // Tylko wezly z wlasnym tekstem - inaczej ten sam napis bylby liczony tyle
  // razy, ile ma nad soba pojemnikow.
  const wlasnyTekst = (el) => Array.from(el.childNodes)
    .some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
  const opis = (el) => {
    const t = el.tagName.toLowerCase();
    const k = (el.className && typeof el.className === 'string')
      ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return (el.id ? '#' + el.id : t + k).slice(0, 40);
  };
  const zle = [];
  let zbadane = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!wlasnyTekst(el) || el.disabled) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none') continue;
    const o = parseFloat(st.opacity);
    if (!o) continue;
    if (!el.getClientRects().length) continue;
    const px = parseFloat(st.fontSize);
    const duzy = px >= 24 || (px >= 18.66 && parseInt(st.fontWeight, 10) >= 700);
    const t = tlo(el);
    const kol = skl(st.color).rgb.map((v, i) => o * v + (1 - o) * t[i]);
    const r = stos(kol, t);
    zbadane += 1;
    const prog = duzy ? 3 : 4.5;
    if (r < prog) zle.push([opis(el), Math.round(r * 100) / 100, px, prog]);
  }
  return JSON.stringify({ zbadane, zle });
})()'''

powloka = polacz(cel('ui/index.html'), 60)
ocen(powloka, 'window.lynx.nowaKarta("lynx://start")')
time.sleep(2)

bledy = 0
zbadane = 0
for motyw in ('ciemny', 'jasny'):
    ocen(powloka, 'window.lynx.zapiszUstawienia({motyw: "%s"})' % motyw)
    time.sleep(1.2)
    print('Motyw %s' % motyw)
    for nazwa in STRONY:
        ocen(powloka, 'window.lynx.nawiguj("lynx://%s")' % nazwa)
        adres = None
        for _ in range(25):
            adres = cel('lynx://' + nazwa)
            if adres:
                break
            time.sleep(0.4)
        if not adres:
            print('  BLAD  %-18s strona sie nie otworzyla' % nazwa)
            bledy += 1
            continue
        p = polacz(adres, 20)
        # Strony wypelniaja tresc skryptem po wczytaniu - pomiar bez czekania
        # trafial w pusty dokument i konczyl sie zerem zbadanych wezlow.
        ocen(p, GOTOWOSC)
        wynik = ocen(p, POMIAR)
        p.zamknij()
        if not isinstance(wynik, str):
            # Przelaczenie motywu potrafi podmienic cel w trakcie pomiaru;
            # jedno ponowienie odroznia usterke od zbiegu okolicznosci.
            time.sleep(1.0)
            adres = cel('lynx://' + nazwa)
            if adres:
                p = polacz(adres, 20)
                ocen(p, GOTOWOSC)
                wynik = ocen(p, POMIAR)
                p.zamknij()
        if not isinstance(wynik, str):
            print('  BLAD  %-18s pomiar nieudany: %s' % (nazwa, wynik))
            bledy += 1
            continue
        d = json.loads(wynik)
        zbadane += d['zbadane']
        if d['zle']:
            bledy += len(d['zle'])
            print('  BLAD  %-18s %d ponizej progu:' % (nazwa, len(d['zle'])))
            for sel, r, px, prog in d['zle'][:5]:
                print('           %-40s %.2f (prog %.1f, %.0fpx)' % (sel, r, prog, px))
        else:
            print('  OK    %-18s %d wezlow' % (nazwa, d['zbadane']))

ocen(powloka, 'window.lynx.zapiszUstawienia({motyw: "ciemny"})')
powloka.zamknij()
print('\nZbadane wezly: %d, ponizej progu: %d' % (zbadane, bledy))
sys.exit(1 if bledy else 0)
