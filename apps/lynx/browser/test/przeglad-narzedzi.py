#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Przeglad narzedzi deweloperskich, konsoli strony i widoku dzielonego.

Uruchamiany przy dzialajacej przegladarce z --remote-debugging-port
(domyslnie 9222; inny port: zmienna LYNX_PORT). Kazde sprawdzenie wykonuje
realna akcje w powloce i odczytuje skutek ze stanu procesu glownego albo DOM.
"""
import json
import os
import socket
import sys
import time
import urllib.request

sys.path.insert(0, os.environ.get('LYNX_AI_KATALOG') or os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol  # noqa: E402

PORT = os.environ.get('LYNX_PORT', '9222')
licznik_id = [500]
zaliczone = 0
bledy = []


def cel(fragment):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT)):
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    raise SystemExit('nie ma celu: ' + fragment)


def polacz(url):
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=120)
    st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + PORT, url.split(PORT, 1)[1])
    return ws_protokol.PolaczenieWS(s, st, maskuj=True)


def ocen(p, wyrazenie):
    licznik_id[0] += 1
    ident = licznik_id[0]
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
                return {'blad': str(wynik['exceptionDetails'])[:200]}
            return wynik.get('result', {}).get('value')


def sprawdz(nazwa, warunek, szczegol=''):
    global zaliczone
    if warunek:
        zaliczone += 1
        print('  OK   %s' % nazwa)
    else:
        bledy.append(nazwa + (' — ' + str(szczegol) if szczegol else ''))
        print('  BLAD %s %s' % (nazwa, szczegol))



def czekaj_na_adres(p, fragment, prob=20):
    """Czeka, az pasek adresu pokaze zadany fragment - na obciazonej maszynie
    nawigacja trwa dluzej niz staly odstep, a przeglad nie moze byc loteria."""
    for _ in range(prob):
        time.sleep(0.5)
        biezacy = ocen(p, "document.getElementById('pole-adresu').value")
        if fragment in str(biezacy):
            return True
    return False


def main():
    ui = polacz(cel('ui/index.html'))

    # --- Konsola strony ---
    ocen(ui, "window.lynx.konsola.panel(false)")
    time.sleep(0.3)
    sprawdz('dok konsoli domyslnie zamkniety',
            ocen(ui, "document.getElementById('dok-konsoli').classList.contains('ukryty')") is True)

    ocen(ui, "window.lynx.konsola.panel(true)")
    time.sleep(0.5)
    sprawdz('dok konsoli otwiera sie',
            ocen(ui, "!document.getElementById('dok-konsoli').classList.contains('ukryty')") is True)

    # Wiersz polecen dziala tylko na stronach WWW - na lynx:// jest zablokowany
    # (uprzywilejowany most). Przed proba przechodzimy wiec na zwykla strone.
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:%s/json/version')" % PORT)
    czekaj_na_adres(ui, '127.0.0.1')
    ocen(ui, "window.lynx.konsola.wyczysc()")
    wynik = ocen(ui, "window.lynx.konsola.wykonaj('2+2').then(w => JSON.stringify(w))")
    sprawdz('wiersz polecen liczy wyrazenie', isinstance(wynik, str) and '"4"' in wynik, wynik)

    # Bufor zapisuje sie po stronie procesu glownego - przy obciazonej maszynie
    # wpis bywa o ulamek sekundy pozniej niz odpowiedz wiersza polecen.
    ile = 0
    for _ in range(10):
        time.sleep(0.4)
        ile = ocen(ui, "window.lynx.konsola.lista().then(l => l.length)")
        if isinstance(ile, int) and ile >= 2:
            break
    sprawdz('bufor konsoli zapamietuje polecenie i wynik', isinstance(ile, int) and ile >= 2, ile)

    blad = ocen(ui, "window.lynx.konsola.wykonaj('nie_ma_takiej_funkcji()').then(w => JSON.stringify(w))")
    sprawdz('blad wyrazenia wraca jako blad', isinstance(blad, str) and '"ok":false' in blad, blad)

    ocen(ui, "window.lynx.konsola.wyczysc()")
    time.sleep(0.3)
    sprawdz('czyszczenie oproznia bufor',
            ocen(ui, "window.lynx.konsola.lista().then(l => l.length)") == 0)

    # --- Kopiowanie i przekazanie do Danaco AI ---
    ocen(ui, "window.lynx.konsola.wyczysc()")
    ocen(ui, "window.lynx.konsola.wykonaj('1+1')")
    time.sleep(0.5)
    kopia = ocen(ui, "(async () => { document.getElementById('konsola-kopiuj').click();"
                     " await new Promise(r => setTimeout(r, 500));"
                     " return document.getElementById('powiadomienia').textContent })()")
    sprawdz('kopiowanie zawartosci doku', 'Skopiowano' in str(kopia), kopia)
    brak = ocen(ui, "(async () => { document.getElementById('konsola-ai').click();"
                    " await new Promise(r => setTimeout(r, 1200));"
                    " return document.getElementById('powiadomienia').textContent })()")
    sprawdz('bez bledow nie zawracamy glowy modelowi', 'Brak' in str(brak), brak)
    ocen(ui, "window.lynx.konsola.wykonaj('nie_ma_takiej_funkcji()')")
    time.sleep(0.6)
    sprawdz('blad konsoli otwiera panel Danaco AI',
            ocen(ui, "(async () => { document.getElementById('konsola-ai').click();"
                     " await new Promise(r => setTimeout(r, 800));"
                     " return !document.getElementById('panel-ai').classList.contains('ukryty') })()") is True)
    ocen(ui, "window.lynx.przelaczPanel(false)")
    ocen(ui, "window.lynx.konsola.wyczysc()")

    # Karta musi zdazyc wejsc na strone wewnetrzna - na obciazonej instancji
    # nawigacja trwa dluzej niz dwie sekundy.
    ocen(ui, "window.lynx.nawiguj('lynx://skroty')")
    for _ in range(10):
        time.sleep(0.5)
        if 'lynx://skroty' in str(ocen(ui, "window.lynx.podzialStan()"
                                           ".then(() => document.getElementById('pole-adresu').value)")):
            break
    zablokowane = ocen(ui, "window.lynx.konsola.wykonaj('2+2').then(w => JSON.stringify(w))")
    sprawdz('wiersz polecen zablokowany na stronach lynx://',
            '"ok":false' in str(zablokowane), zablokowane)

    # --- Podglad sieci ---
    ocen(ui, "window.lynx.siec.wyczysc()")
    sprawdz('zakladka Siec przelacza widok doku',
            ocen(ui, "(() => { document.getElementById('zakladka-siec').click();"
                     " return !document.getElementById('siec-widok').classList.contains('ukryty') })()") is True)
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:%s/json/version')" % PORT)
    czekaj_na_adres(ui, '127.0.0.1')
    suma = ocen(ui, "window.lynx.siec.podsumowanie().then(s => JSON.stringify(s))")
    sprawdz('zapytanie trafia do podgladu sieci', '"zadan":0' not in str(suma), suma)
    wiersze = ocen(ui, "(async () => { document.getElementById('zakladka-siec').click();"
                       " await new Promise(r => setTimeout(r, 600));"
                       " return document.getElementById('siec-lista').children.length })()")
    sprawdz('tabela sieci pokazuje wiersze', isinstance(wiersze, int) and wiersze >= 1, wiersze)
    sprawdz('czyszczenie sieci dziala',
            ocen(ui, "window.lynx.siec.wyczysc().then(() => window.lynx.siec.podsumowanie()).then(s => s.zadan)") == 0)
    ocen(ui, "document.getElementById('zakladka-konsola').click()")

    # --- Magazyn strony ---
    ocen(ui, "window.lynx.konsola.wykonaj(\"localStorage.setItem('proba-lynx','wartosc-123') || 'ok'\")")
    time.sleep(0.6)
    spis = ocen(ui, "window.lynx.magazynStrony.spis()"
                    ".then(s => JSON.stringify(s.lokalny.map(w => w.nazwa)))")
    sprawdz('magazyn lokalny widoczny w spisie', 'proba-lynx' in str(spis), spis)
    wiersze = 0
    for _ in range(8):
        wiersze = ocen(ui, "(async () => { document.getElementById('zakladka-magazyn').click();"
                           " await new Promise(r => setTimeout(r, 700));"
                           " return document.getElementById('magazyn-lista').children.length })()")
        if isinstance(wiersze, int) and wiersze >= 1:
            break
        time.sleep(0.5)
    sprawdz('tabela magazynu pokazuje wiersze', isinstance(wiersze, int) and wiersze >= 1, wiersze)
    # Sprawdzamy zniknieciu KONKRETNEGO klucza, nie pustke calego magazynu:
    # inne sprawdzenia tego przegladu tez cos w nim zostawiaja.
    po_usunieciu = ocen(ui, "window.lynx.magazynStrony.usun('lokalny','proba-lynx')"
                            ".then(() => window.lynx.magazynStrony.spis())"
                            ".then(s => JSON.stringify(s.lokalny.map(w => w.nazwa)))")
    sprawdz('usuwanie klucza magazynu dziala',
            'proba-lynx' not in str(po_usunieciu), po_usunieciu)
    ocen(ui, "document.getElementById('zakladka-konsola').click()")

    # --- Emulacja lacza (CDP) ---
    ocen(ui, "window.lynx.siec.wyczysc()")
    sprawdz('tryb offline wlacza sie',
            '"ok":true' in str(ocen(ui, "window.lynx.siec.emulacja('offline').then(w => JSON.stringify(w))")))
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:1/zasob-testowy')")
    time.sleep(2.5)
    ostatnie = ocen(ui, "window.lynx.siec.lista().then(l => JSON.stringify(l.slice(-1)))")
    sprawdz('zadanie bez lacza konczy sie bledem sieci',
            'ERR_' in str(ostatnie), ostatnie)
    sprawdz('lacze wraca do zwyklego',
            '"tryb":"zwykla"' in str(ocen(ui, "window.lynx.siec.emulacja('zwykla').then(w => JSON.stringify(w))")))
    ocen(ui, "window.lynx.siec.wyczysc()")

    # --- Narzedzia deweloperskie ---
    # Stan wyjsciowy: zamkniete (poprzedni przebieg mogl je zostawic otwarte).
    if ocen(ui, "window.lynx.narzedzia.stan()") is True:
        ocen(ui, "window.lynx.narzedzia.przelacz('prawo')")
        time.sleep(0.8)
    sprawdz('DevTools otwieraja sie', ocen(ui, "window.lynx.narzedzia.przelacz('prawo')") is True)
    # Otwarcie DevTools jest asynchroniczne - stan ustala sie po chwili.
    # Na obciazonej instancji (kilkanascie kart) potrafi to potrwac sekunde
    # dluzej, stad odpytywanie zamiast jednego uspienia.
    for _ in range(10):
        time.sleep(0.5)
        if ocen(ui, "window.lynx.narzedzia.stan()") is True:
            break
    sprawdz('stan DevTools zglaszany', ocen(ui, "window.lynx.narzedzia.stan()") is True)
    sprawdz('DevTools zamykaja sie', ocen(ui, "window.lynx.narzedzia.przelacz('prawo')") is False)

    # --- Widok dzielony ---
    ocen(ui, "window.lynx.nowaKarta('lynx://historia')")
    time.sleep(0.8)
    stan = ocen(ui, "window.lynx.podzialStan().then(s => JSON.stringify(s))")
    if '"wlaczony":false' in str(stan):
        ocen(ui, "window.lynx.podzial(null)")
        time.sleep(0.6)
    sprawdz('widok dzielony wlaczony',
            '"wlaczony":true' in str(ocen(ui, "window.lynx.podzialStan().then(s => JSON.stringify(s))")))

    sprawdz('uklad przelacza sie na poziomy',
            ocen(ui, "window.lynx.podzialUklad('poziom')") == 'poziom')
    sprawdz('uklad wraca na pionowy',
            ocen(ui, "window.lynx.podzialUklad('pion')") == 'pion')
    sprawdz('proporcja przyjmuje 0.3',
            abs((ocen(ui, "window.lynx.podzialProporcja(0.3)") or 0) - 0.3) < 0.001)
    sprawdz('proporcja obcieta do zakresu',
            abs((ocen(ui, "window.lynx.podzialProporcja(0.95)") or 0) - 0.8) < 0.001)
    ocen(ui, "window.lynx.podzialProporcja(0.5)")
    sprawdz('zamiana stron podzialu dziala',
            ocen(ui, "window.lynx.podzialZamien()") is True)

    # --- Aplikacje witryn ---
    adres = 'http://127.0.0.1:%s/json/version' % PORT
    wynik = ocen(ui, "window.lynx.aplikacje.zainstaluj({url:'%s',nazwa:'Proba CDP'})"
                     ".then(w => JSON.stringify(w))" % adres)
    sprawdz('instalacja witryny jako aplikacji', '"ok":true' in str(wynik), wynik)
    ident = ''
    try:
        ident = json.loads(wynik)['id']
    except Exception:
        pass
    sprawdz('aplikacja ma identyfikator z portem', ident.endswith('-' + PORT), ident)
    uruch = ocen(ui, "window.lynx.aplikacje.uruchom('%s').then(w => JSON.stringify(w))" % ident)
    sprawdz('okno aplikacji uruchamia sie', '"ok":true' in str(uruch), uruch)
    time.sleep(1.5)
    sprawdz('lista zglasza otwarte okno',
            'true' in str(ocen(ui, "window.lynx.aplikacje.lista()"
                                   ".then(l => l.filter(p => p.id === '%s').map(p => p.otwarta).join())" % ident)))
    sprawdz('usuwanie aplikacji zamyka okno',
            ocen(ui, "window.lynx.aplikacje.usun('%s')" % ident) is True)

    # --- Trwaly bilans tarczy ---
    ocen(ui, "window.lynx.nawiguj('https://example.com/')")
    time.sleep(3.5)
    przed_bilans = ocen(ui, "window.lynx.tarcza.stan().then(s => s.zablokowaneRazem || 0)")
    ocen(ui, "window.lynx.konsola.wykonaj(\"fetch('https://www.google-analytics.com/collect')"
             ".then(() => 'ok').catch(e => 'blad')\")")
    time.sleep(2.5)
    po_bilansie = ocen(ui, "window.lynx.tarcza.stan().then(s => s.zablokowaneRazem || 0)")
    sprawdz('tarcza liczy zablokowane zadania w bilansie trwalym',
            isinstance(przed_bilans, int) and isinstance(po_bilansie, int)
            and po_bilansie > przed_bilans, (przed_bilans, po_bilansie))
    sprawdz('bilans zna najczestsze domeny',
            'google-analytics' in str(ocen(ui, "window.lynx.tarcza.stan()"
                                              ".then(s => JSON.stringify(s.najczestsze))")))

    # --- Przestrzen jako przelaczenie kontekstu ---
    ocen(ui, "window.lynx.nowaKarta('lynx://skroty')")
    time.sleep(2)
    zapis = ocen(ui, "window.lynx.przestrzenie.zapisz('Proba przelaczenia').then(p => JSON.stringify(p))")
    ocen(ui, "window.lynx.nowaKarta('lynx://notatki')")
    ocen(ui, "window.lynx.nowaKarta('lynx://zrzuty')")
    time.sleep(2.5)
    przed_kart = ocen(ui, "document.querySelectorAll('.karta').length")
    ident_p = ''
    try:
        ident_p = json.loads(zapis)['id']
    except Exception:
        pass
    odtworzone = ocen(ui, "window.lynx.przestrzenie.otworz('%s', {przelacz: true}).then(x => x)" % ident_p)
    time.sleep(3)
    po_kartach = ocen(ui, "document.querySelectorAll('.karta').length")
    sprawdz('przelaczenie na przestrzen zamyka dotychczasowe karty',
            isinstance(przed_kart, int) and isinstance(po_kartach, int)
            and isinstance(odtworzone, int) and po_kartach == odtworzone,
            (przed_kart, po_kartach, odtworzone))
    if ident_p:
        ocen(ui, "window.lynx.przestrzenie.usun('%s')" % ident_p)

    # --- Foldery zakladek ---
    ocen(ui, "window.lynx.nowaKarta('lynx://zakladki')")
    time.sleep(3)
    strona = polacz(cel('lynx://zakladki'))
    lista_zak = ocen(strona, "window.lynxWewnetrzne.zakladkiLista().then(l => JSON.stringify(l))")
    try:
        wpisy = json.loads(lista_zak)
    except Exception:
        wpisy = []
    if not wpisy:
        # Swiezy profil nie ma zakladek: zakladamy jedna na stronie skrotow,
        # a potem czytamy liste ponownie ze strony zakladek.
        ocen(ui, "window.lynx.nowaKarta('lynx://skroty')")
        time.sleep(2.5)
        ocen(ui, "window.lynx.przelaczZakladke()")
        time.sleep(1)
        surowe = ocen(strona, "window.lynxWewnetrzne.zakladkiLista()"
                              ".then(l => JSON.stringify(l))")
        try:
            wpisy = json.loads(surowe) if isinstance(surowe, str) else []
        except Exception:
            wpisy = []
    sprawdz('jest co najmniej jedna zakladka do proby', bool(wpisy), lista_zak)
    if wpisy:
        idz = wpisy[0]['id']
        sprawdz('zakladke da sie przeniesc do folderu',
                ocen(strona, "window.lynxWewnetrzne.zakladkiZmien(%d,{folder:'Proba folderu'})"
                             ".then(x => x)" % idz) is True)
        time.sleep(0.8)
        # Spis folderow strona sklada z samych zakladek - mostek nie wystawia
        # osobnego kanalu, zeby nie trzymac powierzchni, ktorej nikt nie wola.
        sprawdz('folder pojawia sie przy zakladce',
                'Proba folderu' in str(ocen(strona, "window.lynxWewnetrzne.zakladkiLista()"
                                                    ".then(l => JSON.stringify(l))")))
        folderow = ocen(ui, "(async () => { await new Promise(r => setTimeout(r, 800));"
                            " return document.querySelectorAll('.folder-pasek').length })()")
        sprawdz('pasek zakladek pokazuje folder jako jeden przycisk',
                isinstance(folderow, int) and folderow >= 1, folderow)
        sprawdz('adres zakladki da sie poprawic',
                ocen(strona, "window.lynxWewnetrzne.zakladkiZmien(%d,{url:'lynx://informacje'})"
                             ".then(x => x)" % idz) is True)
        ocen(strona, "window.lynxWewnetrzne.zakladkiZmien(%d,{folder:''})" % idz)
    strona.zamknij()

    # --- Dok ustepuje panelowi, Escape zamyka menu kartowe ---
    bez = ocen(ui, "(async () => { await window.lynx.konsola.panel(true);"
                   " await new Promise(r => setTimeout(r, 400));"
                   " return Math.round(document.getElementById('dok-konsoli').getBoundingClientRect().right) })()")
    zpanelem = ocen(ui, "(async () => { await window.lynx.przelaczPanel(true);"
                        " await new Promise(r => setTimeout(r, 500));"
                        " return Math.round(document.getElementById('dok-konsoli').getBoundingClientRect().right) })()")
    sprawdz('dok konsoli ustepuje panelowi AI',
            isinstance(bez, int) and isinstance(zpanelem, int) and bez - zpanelem == 400, (bez, zpanelem))
    ocen(ui, "window.lynx.przelaczPanel(false)")
    sprawdz('Escape zamyka menu kartowe',
            ocen(ui, "(() => { const m = document.createElement('div'); m.id = 'menu-kontekstowe';"
                     " document.body.appendChild(m);"
                     " document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));"
                     " return !document.getElementById('menu-kontekstowe') })()") is True)

    # --- Prywatnosc karty prywatnej wobec modelu ---
    ocen(ui, "window.lynx.nowaKarta('https://example.com/', {prywatna: true})")
    time.sleep(3.5)
    odmowa = ocen(ui, "window.lynx.ai.kontekstStrony('strona').then(w => JSON.stringify(w))")
    sprawdz('tresc karty prywatnej nie idzie do modelu',
            '"ok":false' in str(odmowa) and 'prywatnej' in str(odmowa), odmowa)
    ocen(ui, "window.lynx.zamknijKarte(null)")

    # --- Konta uzytkownika ---
    ocen(ui, "window.lynx.konta.przelacz('domyslne')")
    time.sleep(1.0)
    dod = ocen(ui, "window.lynx.konta.dodaj('Proba konta').then(w => JSON.stringify(w))")
    ident = ''
    try:
        ident = json.loads(dod)['id'] if '"ok":true' in str(dod) else ''
    except Exception:
        pass
    if not ident:
        lista_kont = ocen(ui, "window.lynx.konta.lista().then(l => JSON.stringify(l))")
        try:
            ident = [k['id'] for k in json.loads(lista_kont) if k['nazwa'] == 'Proba konta'][0]
        except Exception:
            ident = ''
    sprawdz('konto da sie utworzyc', bool(ident), dod)

    ocen(ui, "window.lynx.nawiguj('lynx://skroty')")
    time.sleep(2)
    # Przelacznik gwiazdki dziala w obie strony: jesli poprzedni przebieg
    # zostawil zakladke, pierwsze klikniecie ja kasuje - wtedy klikamy jeszcze raz.
    ocen(ui, "window.lynx.przelaczZakladke()")
    time.sleep(0.5)
    w_glownym = ocen(ui, "window.lynx.listaZakladek().then(l => l.length)")
    if w_glownym == 0:
        ocen(ui, "window.lynx.przelaczZakladke()")
        time.sleep(0.5)
        w_glownym = ocen(ui, "window.lynx.listaZakladek().then(l => l.length)")
    ocen(ui, "window.lynx.konta.przelacz('%s')" % ident)
    time.sleep(1.5)
    w_nowym = ocen(ui, "window.lynx.listaZakladek().then(l => l.length)")
    sprawdz('konto ma wlasne zakladki', isinstance(w_glownym, int) and w_glownym > 0 and w_nowym == 0,
            (w_glownym, w_nowym))

    sprawdz('barwa akcentu konta trafia do powloki',
            ocen(ui, "window.lynx.konta.zmien('%s',{personalizacja:{barwaAkcentu:'#3B6FB0'}})"
                     ".then(() => new Promise(r => setTimeout(r, 400)))"
                     ".then(() => getComputedStyle(document.documentElement)"
                     ".getPropertyValue('--dn-zloto-500').trim())" % ident) == '#3B6FB0')
    sprawdz('wstazka konta ukrywa przycisk',
            ocen(ui, "window.lynx.konta.zmien('%s',{personalizacja:{wstazka:{zrzut:false}}})"
                     ".then(() => new Promise(r => setTimeout(r, 400)))"
                     ".then(() => getComputedStyle(document.getElementById('przycisk-zrzut')).display)"
                     % ident) == 'none')
    ocen(ui, "window.lynx.konta.przelacz('domyslne')")
    time.sleep(1.2)
    # Sesja Chromium: magazyn strony nie przechodzi miedzy kontami.
    ocen(ui, "window.lynx.konta.przelacz('domyslne')")
    time.sleep(1.5)
    ocen(ui, "window.lynx.nowaKarta('http://127.0.0.1:%s/json/version')" % PORT)
    time.sleep(2.5)
    ocen(ui, "window.lynx.konsola.wykonaj(\"localStorage.setItem('konto','glowne') || 'ok'\")")
    time.sleep(0.5)
    ocen(ui, "window.lynx.konta.przelacz('%s')" % ident)
    time.sleep(1.5)
    ocen(ui, "window.lynx.nowaKarta('http://127.0.0.1:%s/json/version')" % PORT)
    time.sleep(2.5)
    obce = ocen(ui, "window.lynx.konsola.wykonaj(\"String(localStorage.getItem('konto'))\")"
                    ".then(w => w.wynik)")
    sprawdz('konto ma wlasna sesje Chromium (magazyn strony)', str(obce).strip() == 'null', obce)

    ocen(ui, "window.lynx.konta.przelacz('domyslne')")
    time.sleep(1.5)
    sprawdz('powrot na konto glowne przywraca jego zakladki',
            ocen(ui, "window.lynx.listaZakladek().then(l => l.length)") == w_glownym)
    ocen(ui, "window.lynx.konta.usun('%s')" % ident)

    # --- Pulpit personalizowany ---
    ocen(ui, "window.lynx.nawiguj('lynx://start')")
    time.sleep(4)
    widzety = ocen(ui, "window.lynx.konta.aktywne().then(k => k ? 1 : 0)")
    sprawdz('konto aktywne dostepne dla pulpitu', widzety == 1, widzety)

    # --- Pasek zakladek chowany ustawieniem ---
    ocen(ui, "window.lynx.zapiszUstawienia({paskaZakladek: false})")
    time.sleep(0.8)
    sprawdz('pasek zakladek chowa sie na zyczenie',
            ocen(ui, "getComputedStyle(document.getElementById('wiersz-zakladek')).display")
            == 'none')
    ocen(ui, "window.lynx.zapiszUstawienia({paskaZakladek: true})")
    time.sleep(0.8)
    sprawdz('pasek zakladek wraca',
            ocen(ui, "getComputedStyle(document.getElementById('wiersz-zakladek')).display")
            != 'none')

    # --- Kafle pulpitu: wszystkie widzety konta ---
    ocen(ui, "window.lynx.nowaKarta('lynx://start')")
    time.sleep(4)
    strona_start = polacz(cel('lynx://start'))
    kafle = ocen(strona_start, "JSON.stringify([...document.querySelectorAll('.widzet .tytul')]"
                               ".map(e => e.textContent))")
    for nazwa in ('Pogoda', 'Skrzynka', 'YouTube', 'Danaco LEX', 'Usługi Danaco'):
        sprawdz('pulpit ma kafel: ' + nazwa, nazwa in str(kafle), kafle)

    # --- Uslugi Grupy Danaco ---
    spis = ocen(ui, "window.lynx.nowaKarta('lynx://danaco').then(() => true)")
    sprawdz('strona uslug otwiera sie', spis is True, spis)

    # --- Pionowy pasek kart ---
    ocen(ui, "window.lynx.zapiszUstawienia({kartyPionowo:true})")
    time.sleep(0.8)
    sprawdz('powloka przechodzi na pasek pionowy',
            ocen(ui, "document.documentElement.dataset.karty") == 'pionowo')
    sprawdz('kolumna kart ma 240 px (tyle wycina proces glowny)',
            ocen(ui, "Math.round(document.getElementById('wiersz-kart').getBoundingClientRect().width)") == 240)
    sprawdz('pasek gorny ustepuje kolumnie',
            ocen(ui, "Math.round(document.getElementById('pasek-gorny').getBoundingClientRect().left)") == 240)
    ocen(ui, "window.lynx.zapiszUstawienia({kartyPionowo:false})")
    time.sleep(0.8)
    sprawdz('powrot do paska poziomego',
            ocen(ui, "document.documentElement.dataset.karty") == 'poziomo')

    # --- Przywrocenie ustawien domyslnych ---
    ocen(ui, "window.lynx.zapiszUstawienia({gestoscInterfejsu: 'zwarta'})")
    time.sleep(0.6)
    ocen(ui, "window.lynx.nowaKarta('lynx://ustawienia')")
    time.sleep(3)
    ust = polacz(cel('lynx://ustawienia'))
    ocen(ust, "window.lynxWewnetrzne.ustawieniaDomyslne()")
    time.sleep(1)
    po_domyslnych = ocen(ui, "window.lynx.pobierzUstawienia()"
                             ".then(u => JSON.stringify({g: u.gestoscInterfejsu, t: Boolean(u.aiToken)}))")
    sprawdz('przywrocenie domyslnych zeruje wyglad', '"g":"zwykla"' in str(po_domyslnych),
            po_domyslnych)

    # --- Naglowki zadania w podgladzie sieci ---
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:%s/json/version')" % PORT)
    czekaj_na_adres(ui, '127.0.0.1')
    ocen(ui, "document.getElementById('zakladka-siec').click()")
    time.sleep(1.5)
    naglowki = ocen(ui, "(() => { const w = document.querySelector('#siec-lista tr');"
                        " if (!w) return 'brak wiersza';"
                        " w.dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));"
                        " const d = document.querySelector('.siec-naglowki');"
                        " return d ? d.textContent.slice(0, 120) : 'brak naglowkow'; })()")
    sprawdz('podglad sieci rozwija naglowki zadania',
            'Wys' in str(naglowki) or 'Odpowied' in str(naglowki), naglowki)
    ocen(ui, "document.getElementById('zakladka-konsola').click()")

    # --- Decyzje uprawnien w panelu klodki ---
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:%s/json/version')" % PORT)
    time.sleep(2)
    ocen(ui, "window.lynx.uprawnienia.rozstrzygnij("
             "'http://127.0.0.1:%s|media', true, true)" % PORT)
    ocen(ui, "document.getElementById('klodka').click()")
    time.sleep(1.2)
    panel = ocen(ui, "document.getElementById('klodka-szczegoly').textContent")
    sprawdz('panel klodki wymienia decyzje uprawnien', 'zgoda' in str(panel), panel)
    cofniete = ocen(ui, "(() => { const b = document.querySelector('#klodka-szczegoly button');"
                        " if (!b) return 'brak'; b.click();"
                        " return new Promise(r => setTimeout(() => window.lynx.uprawnienia.lista()"
                        ".then(l => r(String(l.length))), 1200)); })()")
    sprawdz('cofniecie z panelu zdejmuje decyzje', cofniete == '0', cofniete)
    ocen(ui, "document.getElementById('klodka').click()")

    # --- Favikona na pasku zakladek ---
    # Zrodlem jest adres strony, nie adres ikony: modul siega po pamiec
    # podreczna hosta, a gdy jej nie ma - po /favicon.ico w korzeniu witryny.
    ikona_zakl = ocen(ui, "window.lynx.favikonaZakladki('http://127.0.0.1:%s/json/version')"
                          ".then(d => String(d === null))" % PORT)
    sprawdz('brak favikony wraca jako null, nie jako blad', ikona_zakl == 'true', ikona_zakl)

    # --- Przelacznik kont pod przyciskiem konta ---
    ocen(ui, "document.getElementById('przycisk-konto').click()")
    time.sleep(0.8)
    menu_kont = ocen(ui, "JSON.stringify([...document.querySelectorAll('#menu-kontekstowe *')]"
                         ".map(e => e.textContent).filter(t => t && t.length < 40))")
    sprawdz('przycisk konta otwiera menu z kontami',
            'Zarz' in str(menu_kont) and 'Konto' in str(menu_kont), menu_kont)
    ocen(ui, "document.getElementById('menu-kontekstowe') && "
             "document.getElementById('menu-kontekstowe').remove()")

    # --- Podpowiedzi omniboksu znaja otwarte karty ---
    ocen(ui, "window.lynx.nowaKarta('lynx://skroty')")
    time.sleep(2.5)
    ocen(ui, "window.lynx.nowaKarta('lynx://start')")
    time.sleep(2)
    podp = ocen(ui, "window.lynx.podpowiedzi('skroty').then(l => JSON.stringify(l))")
    sprawdz('podpowiedzi zawieraja otwarta karte',
            '"rodzaj":"karta"' in str(podp), podp)
    sprawdz('podpowiedz karty niesie identyfikator karty',
            '"adres":"karta:' in str(podp), podp)

    # --- Kolejnosc zakladek ---
    ocen(ui, "window.lynx.dodajZakladke('https://kolejnosc-jeden.test', 'Jeden')")
    ocen(ui, "window.lynx.dodajZakladke('https://kolejnosc-dwa.test', 'Dwa')")
    time.sleep(0.8)
    spis_z = ocen(ui, "window.lynx.listaZakladek().then(l => JSON.stringify("
                      "l.slice(-2).map(z => z.url)))")
    id_ostatniej = ocen(ui, "window.lynx.listaZakladek().then(l => l[l.length - 1].id)")
    ocen(ui, "window.lynx.przesunZakladke(%s, -1)" % id_ostatniej)
    time.sleep(0.6)
    po_zamianie = ocen(ui, "window.lynx.listaZakladek().then(l => JSON.stringify("
                           "l.slice(-2).map(z => z.url)))")
    sprawdz('przesuniecie zmienia kolejnosc zakladek',
            str(spis_z) != str(po_zamianie) and 'kolejnosc-dwa' in str(po_zamianie),
            (spis_z, po_zamianie))
    ocen(ui, "window.lynx.listaZakladek().then(l => Promise.all(l"
             ".filter(z => z.url.includes('kolejnosc-')).map(z => window.lynx.usunZakladke(z.id))))")

    # --- Wyszukiwarki wlasne Operatora ---
    ocen(ui, "window.lynx.zapiszUstawienia({wyszukiwarkiWlasne: ["
             "{klucz:'probna', nazwa:'Probna', adres:'http://127.0.0.1:%s/szukaj?q='},"
             "{klucz:'zla', nazwa:'Zla', adres:'ftp://przyklad.test/?q='},"
             "{klucz:'google', nazwa:'Podszywka', adres:'http://127.0.0.1/?q='}]})" % PORT)
    time.sleep(0.8)
    wlasne = ocen(ui, "window.lynx.pobierzUstawienia()"
                      ".then(u => JSON.stringify(u.wyszukiwarkiWlasne))")
    sprawdz('zapisana jest tylko poprawna wyszukiwarka wlasna',
            str(wlasne).count('"klucz"') == 1 and 'probna' in str(wlasne), wlasne)
    sprawdz('wyszukiwarka wlasna jest na liscie do wyboru',
            ocen(ui, "window.lynx.pobierzUstawienia()"
                     ".then(u => String(Boolean(u._wyszukiwarki.probna)))") == 'true')
    # Skrot z klucza wlasnego: po nawigacji pasek adresu pokazuje adres
    # zlozony z wyszukiwarki wlasnej, a nie zapytanie do wyszukiwarki domyslnej.
    ocen(ui, "window.lynx.nawiguj('probna podatek')")
    time.sleep(2.5)
    adres_wlasny = ocen(ui, "document.getElementById('pole-adresu').value")
    sprawdz('klucz wlasnej dziala jako skrot omniboksu',
            'szukaj?q=podatek' in str(adres_wlasny), adres_wlasny)
    ocen(ui, "window.lynx.zapiszUstawienia({wyszukiwarkiWlasne: []})")

    # --- Barwy poszczegolnych elementow konta ---
    ocen(ui, "window.lynx.konta.zmien('domyslne',"
             " {personalizacja: {barwy: {tlo: '#123456', nieznane: '#000000'}}})")
    time.sleep(1)
    sprawdz('barwa elementu trafia do powloki',
            ocen(ui, "getComputedStyle(document.documentElement)"
                     ".getPropertyValue('--dn-tlo').trim()") == '#123456')
    sprawdz('nieznany klucz barwy jest odsiewany',
            ocen(ui, "window.lynx.konta.aktywne().then(k =>"
                     " String(k.personalizacja.barwy.nieznane === undefined))") == 'true')
    ocen(ui, "window.lynx.konta.zmien('domyslne', {personalizacja: {barwy: {tlo: ''}}})")
    time.sleep(1)
    sprawdz('zdjecie barwy wraca do motywu',
            ocen(ui, "document.documentElement.style.getPropertyValue('--dn-tlo')") == '')

    # --- Zapis strony na dysk ---
    ocen(ui, "window.lynx.nawiguj('http://127.0.0.1:%s/json/version')" % PORT)
    time.sleep(2)
    plik = '/var/tmp/lynx-przeglad-zapis.html'
    zapis = ocen(ui, "window.lynx.zrzuty.zapiszStrone('%s').then(w => JSON.stringify(w))" % plik)
    sprawdz('zapis strony na dysk konczy sie plikiem',
            '"ok":true' in str(zapis) and os.path.exists(plik)
            and os.path.getsize(plik) > 0, zapis)
    try:
        os.remove(plik)
    except OSError:
        pass

    # --- Token rdzenia AI bez sekretu w pakiecie ---
    # Gdy usluga AI dziala, przegladarka musi sie z nia zlaczyc samym plikiem
    # tokenu uslugi - w ustawieniach nie ma zadnego tokenu domyslnego.
    stan_ai = ocen(ui, "window.lynx.ai.stanPolaczenia().then(s => JSON.stringify("
                       "{stan: s.stan, nazwa: s.powitanie && s.powitanie.nazwa}))")
    usluga_ai = 'true' == str(ocen(ui, "window.lynx.uslugi.stan().then(l => String("
                                       "l.some(u => u.id === 'ai' && u.stan === 'dostepna')))"))
    if usluga_ai:
        sprawdz('rdzen AI laczy sie bez tokenu w pakiecie',
                '"stan":"online"' in str(stan_ai), stan_ai)
    else:
        print('  --   usluga AI nie dziala, pomijam sprawdzenie tokenu')
    sprawdz('ustawienia nie zawieraja tokenu domyslnego',
            ocen(ui, "window.lynx.pobierzUstawienia().then(u => "
                     "String(!u.aiToken && !u.rdzenToken))") == 'true')

    # --- Subskrypcja listy tarczy ---
    wbudowane = ocen(ui, "window.lynx.tarcza.stan().then(s => s.liczbaDomen)")
    zly = ocen(ui, "window.lynx.tarcza.aktualizujListe('ftp://przyklad.test/l.txt')"
                   ".then(w => JSON.stringify(w))")
    sprawdz('tarcza odrzuca adres listy bez http', '"ok":false' in str(zly), zly)
    pusty = ocen(ui, "window.lynx.tarcza.aktualizujListe("
                     "'http://127.0.0.1:%s/json/version').then(w => JSON.stringify(w))" % PORT)
    sprawdz('zrodlo bez domen nie podmienia listy',
            '"ok":false' in str(pusty)
            and ocen(ui, "window.lynx.tarcza.stan().then(s => s.liczbaDomen)") == wbudowane,
            pusty)
    sprawdz('usuniecie subskrypcji zostawia liste wbudowana',
            ocen(ui, "window.lynx.tarcza.usunZrodlo()"
                     ".then(() => window.lynx.tarcza.stan()).then(s => s.zrodloListy)") == '')

    # --- Strona historii: klawiatura, cofniecie usuniecia, potwierdzenie ---
    ocen(ui, "window.lynx.nowaKarta('http://127.0.0.1:%s/json/version')" % PORT)
    time.sleep(2)
    ocen(ui, "window.lynx.nowaKarta('lynx://historia')")
    time.sleep(3)
    hist = polacz(cel('lynx://historia'))
    sprawdz('wiersze historii sa w kolejnosci Tab',
            ocen(hist, "document.querySelector('.wpis .tresc').tabIndex") == 0)
    sprawdz('wiersz historii ma role odsylacza',
            ocen(hist, "document.querySelector('.wpis .tresc').getAttribute('role')") == 'link')
    przed_h = ocen(hist, "document.querySelectorAll('.wpis').length")
    ocen(hist, "document.querySelector('.wpis .usun').click()")
    time.sleep(1.2)
    sprawdz('usuniecie wpisu proponuje cofniecie',
            ocen(hist, "document.getElementById('pasek-cofniecia').hasAttribute('data-widoczny')") is True)
    ocen(hist, "document.getElementById('cofnij').click()")
    time.sleep(1.2)
    sprawdz('cofniecie przywraca wpis historii',
            ocen(hist, "document.querySelectorAll('.wpis').length") == przed_h,
            (przed_h, ocen(hist, "document.querySelectorAll('.wpis').length")))
    ocen(hist, "document.getElementById('wyczysc').click()")
    time.sleep(0.6)
    sprawdz('czyszczenie historii pyta o potwierdzenie',
            ocen(hist, "document.getElementById('okno-czyszczenia').open") is True)
    ocen(hist, "document.getElementById('anuluj-czyszczenie').click()")
    time.sleep(0.8)
    sprawdz('anulowanie zostawia historie nietknieta',
            ocen(hist, "document.querySelectorAll('.wpis').length") == przed_h)

    # --- Pytanie o decyzje nie moze zniknac pod naporem powiadomien ---
    ocen(ui, "window.lynxPowloka.pytanie('Pytanie kontrolne',"
             " [{tekst:'Nie'},{tekst:'Tak', glowny:true}])")
    ocen(ui, "for (let i = 0; i < 8; i++) window.lynxPowloka.powiadom('szum ' + i)")
    time.sleep(0.4)
    sprawdz('pytanie o decyzje przezywa nawal powiadomien',
            ocen(ui, "document.querySelectorAll('#powiadomienia [data-trwale]').length") == 1)
    sprawdz('pytanie ma role okna dialogowego',
            ocen(ui, "document.querySelector('#powiadomienia [data-trwale]')"
                     ".getAttribute('role')") == 'alertdialog')
    sprawdz('fokus stoi na przycisku glownym pytania',
            ocen(ui, "String(document.activeElement && document.activeElement.className)")
            == 'glowny')
    ocen(ui, "document.querySelector('#powiadomienia [data-trwale]').remove()")

    # --- Znacznik powiekszenia jako przycisk powrotu do 100% ---
    ocen(ui, "window.lynx.powiekszenie(1)")
    time.sleep(0.5)
    sprawdz('znacznik powiekszenia pokazuje sie po zmianie',
            ocen(ui, "!document.getElementById('znacznik-powiekszenia').classList.contains('ukryty')") is True)
    ocen(ui, "document.getElementById('znacznik-powiekszenia').click()")
    time.sleep(0.6)
    sprawdz('klikniecie znacznika wraca do 100%',
            ocen(ui, "document.getElementById('znacznik-powiekszenia').classList.contains('ukryty')") is True)

    # --- Zamykanie duplikatow kart ---
    ocen(ui, "(async () => {"
             " await window.lynx.nowaKarta('lynx://skroty');"
             " await window.lynx.nowaKarta('lynx://skroty');"
             " await new Promise(r => setTimeout(r, 1800)); })()")
    time.sleep(1.2)
    przed = ocen(ui, "document.querySelectorAll('.karta').length")
    ile = ocen(ui, "window.lynx.zamknijDuplikaty()")
    time.sleep(0.8)
    po = ocen(ui, "document.querySelectorAll('.karta').length")
    sprawdz('zamykanie duplikatow zwraca liczbe zamknietych',
            isinstance(ile, int) and ile >= 1, ile)
    sprawdz('pasek kart krotszy o zamkniete duplikaty',
            isinstance(po, int) and po == przed - ile, '%s -> %s (ile=%s)' % (przed, po, ile))
    sprawdz('powtorzenie nie ma juz czego zamykac',
            ocen(ui, "window.lynx.zamknijDuplikaty()") == 0)

    print('\nZaliczone: %d, bledy: %d' % (zaliczone, len(bledy)))
    for b in bledy:
        print('  - ' + b)
    return 1 if bledy else 0


if __name__ == '__main__':
    sys.exit(main())
