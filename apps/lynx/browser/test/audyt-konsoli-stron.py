#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt konsoli stron wewnetrznych lynx://.

Otwiera po kolei kazda ze stron z bialej listy, przeladowuje ja i zbiera bledy
oraz ostrzezenia konsoli. Uzupelnia przeglad-stron.py, ktory sprawdza tresc
i tokeny, ale nie widzi cichych bledow skryptu strony.

Wymaga przegladarki z --remote-debugging-port=9222
(inny port: zmienna LYNX_PORT).
"""
import json, socket, sys, time, urllib.request
sys.path.insert(0, __import__('os').environ.get('LYNX_AI_KATALOG') or __import__('os').path.normpath(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol

# Port debugowania z LYNX_PORT - pozwala mierzyc zbudowany pakiet
# obok instancji deweloperskiej, bez dwoch kopii skryptu.
PORT = __import__('os').environ.get('LYNX_PORT', '9222')

STRONY = ['start','historia','zakladki','pobierania','certyfikaty','ustawienia',
          'rozszerzenia','hasla','czytnik','notatki','zrzuty','przestrzenie',
          'uprawnienia','dane-witryn','zadania','ai','tarcza','skroty','informacje',
          'aplikacje','danaco','konta','ostrzezenie-cert']

def cele():
    return json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT))

def cel(fragment):
    for t in cele():
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    return None

def polacz(url, limit=10):
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=limit)
    st = ws_protokol.uzgodnij_klient(s,'127.0.0.1:' + PORT, url.split(PORT,1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)

powloka = polacz(cel('ui/index.html'), 60)
powloka.wyslij_json({'id':1,'method':'Runtime.evaluate','params':{
    'expression':'window.lynx.nowaKarta("lynx://start")','awaitPromise':True,'returnByValue':True}})
powloka.odbierz_json()
time.sleep(2)

wszystkie = {}
for nazwa in STRONY:
    powloka.wyslij_json({'id':2,'method':'Runtime.evaluate','params':{
        'expression':'window.lynx.nawiguj("lynx://%s")' % nazwa,
        'awaitPromise':True,'returnByValue':True}})
    powloka.odbierz_json()
    adres = None
    for _ in range(25):
        adres = cel('lynx://' + nazwa)
        if adres: break
        time.sleep(0.4)
    if not adres:
        wszystkie[nazwa] = ['(strona sie nie otworzyla)']
        continue
    p = polacz(adres, 6)
    p.wyslij_json({'id':10,'method':'Runtime.enable'})
    p.wyslij_json({'id':11,'method':'Log.enable'})
    p.wyslij_json({'id':12,'method':'Page.reload'})
    zebrane, puste = [], 0
    koniec = time.time() + 8
    while time.time() < koniec and puste < 2:
        r = p.odbierz_json()
        if r is None: puste += 1; continue
        puste = 0
        m, par = r.get('method',''), r.get('params',{})
        if m == 'Runtime.exceptionThrown':
            zebrane.append('wyjatek: ' + json.dumps(par, ensure_ascii=False)[:150])
        elif m == 'Log.entryAdded' and par.get('entry',{}).get('level') in ('error','warning'):
            w = par['entry']; zebrane.append(w['level'] + ': ' + w.get('text','')[:130])
        elif m == 'Runtime.consoleAPICalled' and par.get('type') in ('error','warning'):
            zebrane.append(par['type'] + ': ' + ' '.join(str(a.get('value','')) for a in par.get('args',[]))[:130])
    p.zamknij()
    if zebrane: wszystkie[nazwa] = zebrane

print('strony z uwagami:', len(wszystkie))
for nazwa, lista in wszystkie.items():
    print('==', nazwa)
    for w in lista[:3]: print('   !', w)
if not wszystkie:
    print('wszystkie %d stron bez bledow i ostrzezen konsoli' % len(STRONY))
powloka.zamknij()
