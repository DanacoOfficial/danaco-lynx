#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt konsoli powloki Danaco Lynx.

Wykonuje serie realnych dzialan w interfejsie (karty, zakladki, powiekszenie,
podzial, znajdowanie, warstwy podreczne, przelaczanie torow AI, strony
wewnetrzne) i zbiera bledy oraz ostrzezenia konsoli. Sluzy wylapywaniu wad,
ktorych nie widac na zrzucie - jak odrzucanie favikon przez polityke CSP.

Wymaga przegladarki z --remote-debugging-port=9222
(inny port: zmienna LYNX_PORT).
"""
import json, socket, sys, time, urllib.request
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
        # Krotki limit gniazda: brak zdarzen ma konczyc odczyt, nie blokowac skryptu.
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=8)
    st = ws_protokol.uzgodnij_klient(s,'127.0.0.1:' + PORT, url.split(PORT,1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)

p = polacz(cel('ui/index.html'))
for i, metoda in enumerate(('Runtime.enable','Log.enable','Page.enable')):
    p.wyslij_json({'id': i+1, 'method': metoda})

DZIALANIA = '''(async () => {
  const czekaj = (ms) => new Promise(r => setTimeout(r, ms));
  await window.lynx.nowaKarta('https://danaco-lex.pl/');
  await czekaj(4000);
  await window.lynx.przelaczZakladke();
  await window.lynx.powiekszenie(1);
  await window.lynx.powiekszenie(-1);
  await window.lynx.podzial(null);
  await czekaj(800);
  await window.lynx.podzial(null);
  document.getElementById('przycisk-znajdz').click();
  const pole = document.getElementById('znajdz-pole');
  pole.value = 'prawo'; pole.dispatchEvent(new Event('input'));
  await czekaj(1500);
  document.getElementById('znajdz-zamknij').click();
  document.getElementById('przycisk-menu').click();
  await czekaj(300);
  document.getElementById('przycisk-tarcza').click();
  await czekaj(600);
  document.getElementById('przycisk-pobierania').click();
  await czekaj(600);
  document.getElementById('przycisk-lista-kart').click();
  await czekaj(600);
  document.getElementById('klodka').click();
  await czekaj(800);
  window.lynx.przelaczPanel(true);
  await czekaj(600);
  for (const t of ['group','eadmin','compl','core']) {
    const w = document.querySelector('.konto-tor[data-tor=' + t + ']');
    if (w) { w.click(); await czekaj(400); }
  }
  await window.lynx.nowaKarta('lynx://notatki');
  await czekaj(2000);
  await window.lynx.nowaKarta('lynx://tarcza');
  await czekaj(2000);
  await window.lynx.nowaKarta('lynx://zrzuty');
  await czekaj(2000);
  return 'seria wykonana';
})()'''

p.wyslij_json({'id': 50, 'method':'Runtime.evaluate',
  'params': {'expression': DZIALANIA, 'awaitPromise': True, 'returnByValue': True}})

bledy, ostrzezenia, koniec = [], [], time.time() + 90
gotowe = False
while time.time() < koniec:
    r = p.odbierz_json()
    if r is None: break
    if r.get('id') == 50:
        gotowe = True
        print('seria:', json.dumps(r.get('result',{}), ensure_ascii=False)[:120])
        koniec = min(koniec, time.time() + 5)
        continue
    m = r.get('method','')
    par = r.get('params', {})
    if m == 'Runtime.exceptionThrown':
        bledy.append(json.dumps(par, ensure_ascii=False)[:220])
    elif m == 'Log.entryAdded' and par.get('entry',{}).get('level') in ('error','warning'):
        wpis = par['entry']
        (bledy if wpis['level']=='error' else ostrzezenia).append(
            wpis['level'] + ': ' + wpis.get('text','')[:160])
    elif m == 'Runtime.consoleAPICalled' and par.get('type') in ('error','warning'):
        tresc = ' '.join(str(a.get('value','')) for a in par.get('args',[]))[:160]
        (bledy if par['type']=='error' else ostrzezenia).append(par['type'] + ': ' + tresc)

print('bledy:', len(bledy))
for b in bledy: print('  !', b)
print('ostrzezenia:', len(ostrzezenia))
for o in ostrzezenia[:6]: print('  ~', o)
p.zamknij()
