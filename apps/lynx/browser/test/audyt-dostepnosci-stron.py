#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt dostepnosci klawiaturowej stron wewnetrznych lynx://.

Bada to, czego audyt kontrastu nie widzi: formanty bez nazwy dostepnej,
elementy klikalne nieosiagalne z klawiatury, pola bez etykiety, obrazy bez
alt i powtorzone identyfikatory. Port CDP z LYNX_PORT (domyslnie 9222).
"""
import json, os, socket, sys, time, urllib.request
sys.path.insert(0, os.environ.get('LYNX_AI_KATALOG') or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol

PORT = os.environ.get('LYNX_PORT', '9222')
GOSPODARZ = '127.0.0.1:' + PORT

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
    st = ws_protokol.uzgodnij_klient(s, GOSPODARZ, url.split(PORT, 1)[1])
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
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await new Promise((r) => setTimeout(r, 600));
  return document.querySelectorAll('body *').length;
})()'''

POMIAR = r'''(() => {
  const widoczny = (el) => {
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none'
      && parseFloat(st.opacity) > 0 && el.getClientRects().length > 0;
  };
  const opis = (el) => {
    const t = el.tagName.toLowerCase();
    const k = (el.className && typeof el.className === 'string')
      ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return (el.id ? '#' + el.id : t + k).slice(0, 40);
  };
  const nazwa = (el) => {
    const z = [el.getAttribute('aria-label'), el.getAttribute('title'),
               el.getAttribute('alt'), el.getAttribute('placeholder')];
    const opisany = el.getAttribute('aria-labelledby');
    if (opisany) {
      for (const id of opisany.split(/\s+/)) {
        const w = document.getElementById(id);
        if (w) z.push(w.textContent);
      }
    }
    if (el.id) {
      const lab = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lab) z.push(lab.textContent);
    }
    if (el.closest('label')) z.push(el.closest('label').textContent);
    z.push(el.textContent);
    if (el.tagName === 'SELECT' && el.options.length) z.push('wybor');
    return z.some((s) => s && s.trim().length > 0);
  };
  const FORMANTY = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="checkbox"]';
  const zle = [];
  let zbadane = 0;
  for (const el of document.querySelectorAll(FORMANTY)) {
    if (!widoczny(el) || el.disabled) continue;
    zbadane += 1;
    if (el.type === 'hidden') continue;
    if (!nazwa(el)) zle.push(['bez nazwy dostepnej', opis(el)]);
    if (el.tabIndex < 0) zle.push(['poza kolejnoscia Tab', opis(el)]);
  }
  for (const el of document.querySelectorAll('body *')) {
    if (!widoczny(el) || el.matches(FORMANTY)) continue;
    const rola = el.getAttribute('role');
    const klikalny = el.onclick || (rola && ['button', 'link', 'tab', 'menuitem'].includes(rola));
    if (!klikalny) continue;
    zbadane += 1;
    if (el.tabIndex < 0) zle.push(['klikalny bez fokusu', opis(el)]);
    if (!rola) zle.push(['klikalny bez roli', opis(el)]);
  }
  for (const img of document.querySelectorAll('img')) {
    if (!widoczny(img)) continue;
    zbadane += 1;
    if (img.getAttribute('alt') === null) zle.push(['obraz bez alt', opis(img)]);
  }
  const widziane = new Set();
  for (const el of document.querySelectorAll('[id]')) {
    if (widziane.has(el.id)) zle.push(['powtorzony identyfikator', '#' + el.id]);
    widziane.add(el.id);
  }
  return JSON.stringify({ zbadane, zle });
})()'''


def main():
    adres = cel('ui/index.html')
    if not adres:
        print('BLAD: brak powloki na porcie %s' % PORT)
        return 1
    powloka = polacz(adres, 60)
    ocen(powloka, 'window.lynx.nowaKarta("lynx://start")')
    time.sleep(2)
    bledy = 0
    zbadane = 0
    for nazwa_str in STRONY:
        ocen(powloka, 'window.lynx.nawiguj("lynx://%s")' % nazwa_str)
        adres = None
        for _ in range(25):
            adres = cel('lynx://' + nazwa_str)
            if adres:
                break
            time.sleep(0.4)
        if not adres:
            print('  BLAD  %-18s strona sie nie otworzyla' % nazwa_str)
            bledy += 1
            continue
        p = polacz(adres, 20)
        ocen(p, GOTOWOSC)
        wynik = ocen(p, POMIAR)
        p.zamknij()
        if not isinstance(wynik, str):
            # Cel potrafi zamilknac na chwile; jedno ponowienie odroznia
            # usterke od zbiegu okolicznosci (tak samo w audycie kontrastu).
            time.sleep(1.0)
            adres = cel('lynx://' + nazwa_str)
            if adres:
                p = polacz(adres, 20)
                ocen(p, GOTOWOSC)
                wynik = ocen(p, POMIAR)
                p.zamknij()
        if not isinstance(wynik, str):
            print('  BLAD  %-18s pomiar nieudany: %s' % (nazwa_str, wynik))
            bledy += 1
            continue
        d = json.loads(wynik)
        zbadane += d['zbadane']
        if d['zle']:
            bledy += len(d['zle'])
            print('  BLAD  %-18s %d usterek:' % (nazwa_str, len(d['zle'])))
            for rodzaj, sel in d['zle'][:8]:
                print('           %-26s %s' % (rodzaj, sel))
        else:
            print('  OK    %-18s %d formantow' % (nazwa_str, d['zbadane']))
    powloka.zamknij()
    print('\nZbadane formanty: %d, usterki: %d' % (zbadane, bledy))
    return 1 if bledy else 0


if __name__ == '__main__':
    sys.exit(main())
