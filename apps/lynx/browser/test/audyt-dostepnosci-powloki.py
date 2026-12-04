#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt dostepnosci klawiaturowej POWLOKI (pasek, panele, menu podreczne).

Strony lynx:// ma wlasny audyt; tutaj badamy sam interfejs przegladarki
w kilku stanach: pasek w spoczynku, panel Danaco AI, dok konsoli, panel
klodki, menu glowne i menu kontekstowe karty. Port CDP z LYNX_PORT.
"""
import json, os, socket, sys, time, urllib.request
sys.path.insert(0, os.environ.get('LYNX_AI_KATALOG') or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol

PORT = os.environ.get('LYNX_PORT', '9222')
GOSPODARZ = '127.0.0.1:' + PORT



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

# Stany powloki: nazwa, wyrazenie otwierajace, wyrazenie zamykajace.
STANY = [
    ('pasek w spoczynku', 'true', 'true'),
    ('panel Danaco AI', "window.lynx.panel(true)", "window.lynx.panel(false)"),
    ('dok konsoli', "window.lynx.konsola.panel(true)", "window.lynx.konsola.panel(false)"),
    ('menu glowne', "document.getElementById('przycisk-menu').click()",
     "document.getElementById('menu-podreczne').classList.add('ukryty')"),
    ('panel klodki', "document.getElementById('klodka').click()",
     "document.getElementById('panel-klodki').classList.add('ukryty')"),
    ('menu karty', "document.querySelector('.karta').dispatchEvent("
     "new MouseEvent('contextmenu', { bubbles: true, clientX: 60, clientY: 40 }))",
     "(document.getElementById('menu-kontekstowe') || { remove() {} }).remove()"),
    # Kolumna kart to inny uklad paska, nie inny motyw - formanty sa te same,
    # ale ich kolejnosc w drzewie i widocznosc juz nie.
    ('pasek kart pionowo',
     "(document.documentElement.dataset.karty = 'pionowo', true)",
     "(document.documentElement.dataset.karty = 'poziomo', true)"),
    ('wyszukiwarka kart', "document.getElementById('przycisk-lista-kart').click()",
     "document.getElementById('panel-kart') && "
     "document.getElementById('panel-kart').classList.add('ukryty')"),
]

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
    // Wzorzec tablist: po elementach chodza strzalki, wiec tylko jeden ma
    // tabIndex 0, a reszta -1. To poprawna dostepnosc, nie usterka.
    const lista = el.closest('[role="tablist"]');
    const roving = lista && el.getAttribute('role') === 'tab'
      && [...lista.querySelectorAll('[role="tab"]')].some((x) => x.tabIndex === 0);
    if (el.tabIndex < 0 && !roving) zle.push(['poza kolejnoscia Tab', opis(el)]);
  }
  for (const el of document.querySelectorAll('body *')) {
    if (!widoczny(el) || el.matches(FORMANTY)) continue;
    const rola = el.getAttribute('role');
    const klikalny = el.onclick || (rola && ['button', 'link', 'tab', 'menuitem'].includes(rola));
    if (!klikalny) continue;
    zbadane += 1;
    const listaK = el.closest('[role="tablist"]');
    const rovingK = listaK && el.getAttribute('role') === 'tab'
      && [...listaK.querySelectorAll('[role="tab"]')].some((x) => x.tabIndex === 0);
    if (el.tabIndex < 0 && !rovingK) zle.push(['klikalny bez fokusu', opis(el)]);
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
    p = polacz(adres, 60)
    ocen(p, GOTOWOSC)
    ocen(p, "window.lynx.nowaKarta('lynx://start')")
    time.sleep(2)

    bledy = 0
    zbadane = 0
    for nazwa_stanu, otworz, zamknij in STANY:
        ocen(p, otworz)
        time.sleep(0.8)
        wynik = ocen(p, POMIAR)
        if not isinstance(wynik, str):
            time.sleep(1.0)
            wynik = ocen(p, POMIAR)
        ocen(p, zamknij)
        time.sleep(0.4)
        if not isinstance(wynik, str):
            print('  BLAD  %-20s pomiar nieudany: %s' % (nazwa_stanu, wynik))
            bledy += 1
            continue
        d = json.loads(wynik)
        zbadane += d['zbadane']
        if d['zle']:
            bledy += len(d['zle'])
            print('  BLAD  %-20s %d usterek:' % (nazwa_stanu, len(d['zle'])))
            for rodzaj, sel in d['zle'][:8]:
                print('           %-26s %s' % (rodzaj, sel))
        else:
            print('  OK    %-20s %d formantow' % (nazwa_stanu, d['zbadane']))
    p.zamknij()
    print('\nZbadane formanty powloki: %d, usterki: %d' % (zbadane, bledy))
    return 1 if bledy else 0


if __name__ == '__main__':
    sys.exit(main())
