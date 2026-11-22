#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Audyt pamieci Danaco Lynx: czy zamkniete karty zwalniaja zasoby.

Otwiera kilkanascie kart, mierzy liczbe procesow i sume RSS, zamyka je
i mierzy ponownie. Pomiar 04.09.2026 na danaco-system: start 7 procesow
i 808 MB, po 12 kartach 19 procesow i 2066 MB, po zamknieciu 6 procesow
i 719 MB - zasoby wracaja ponizej stanu wyjsciowego.

Wymaga przegladarki z --remote-debugging-port=9222
(inny port: zmienna LYNX_PORT).
"""
import json, socket, subprocess, sys, time, urllib.request
sys.path.insert(0, __import__('os').environ.get('LYNX_AI_KATALOG') or __import__('os').path.normpath(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol

# Port debugowania z LYNX_PORT - pozwala mierzyc zbudowany pakiet
# obok instancji deweloperskiej, bez dwoch kopii skryptu.
PORT = __import__('os').environ.get('LYNX_PORT', '9222')

def cel(fragment):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT)):
        if fragment in t['url']: return t['webSocketDebuggerUrl']

def polacz(url):
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=180)
    st = ws_protokol.uzgodnij_klient(s,'127.0.0.1:' + PORT, url.split(PORT,1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)

def wykonaj(p, wyrazenie, ident):
    p.wyslij_json({'id':ident,'method':'Runtime.evaluate','params':{
        'expression':wyrazenie,'awaitPromise':True,'returnByValue':True}})
    while True:
        r = p.odbierz_json()
        if r is None or r.get('id')==ident: return r

def procesy():
    w = subprocess.run(['pgrep','-c','-f','electron/dist/electron'], capture_output=True, text=True)
    return int(w.stdout.strip() or 0)

def pamiec_mb():
    w = subprocess.run(['bash','-c',
        "ps -eo rss,cmd | grep '[e]lectron/dist/electron' | awk '{s+=$1} END {print int(s/1024)}'"],
        capture_output=True, text=True)
    return int(w.stdout.strip() or 0)

p = polacz(cel('ui/index.html'))
print('start: procesow', procesy(), '| pamiec', pamiec_mb(), 'MB')

wykonaj(p, '''(async()=>{
  for (let i=0;i<12;i++) await window.lynx.nowaKarta('lynx://skroty');
  await new Promise(r=>setTimeout(r,4000));
  return document.querySelectorAll('#lista-kart .karta').length;
})()''', 1)
print('po 12 kartach: procesow', procesy(), '| pamiec', pamiec_mb(), 'MB')

r = wykonaj(p, '''(async()=>{
  const w = Array.from(document.querySelectorAll('#lista-kart .karta')).slice(1);
  for (const k of w) await window.lynx.zamknijKarte(Number(k.dataset.id));
  await new Promise(r=>setTimeout(r,6000));
  return document.querySelectorAll('#lista-kart .karta').length;
})()''', 2)
time.sleep(5)
print('po zamknieciu: kart', json.dumps(r.get('result',{}).get('result',{}).get('value')),
      '| procesow', procesy(), '| pamiec', pamiec_mb(), 'MB')
p.zamknij()
