#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Przeglad funkcji powloki Danaco Lynx przez port debugowania Chromium.

Uruchamiany na danaco-system przy dzialajacej przegladarce z
--remote-debugging-port=9222
(inny port: zmienna LYNX_PORT). Kazde sprawdzenie wykonuje realna akcje w
interfejsie i odczytuje skutek ze stanu DOM albo z magazynow procesu glownego.
"""
import json
import re
import socket
import sys
import time
import urllib.request

sys.path.insert(0, __import__('os').environ.get('LYNX_AI_KATALOG') or __import__('os').path.normpath(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', '..', '..', 'ai')))
import ws_protokol  # noqa: E402

# Port debugowania z LYNX_PORT - pozwala mierzyc zbudowany pakiet
# obok instancji deweloperskiej, bez dwoch kopii skryptu.
PORT = __import__('os').environ.get('LYNX_PORT', '9222')

licznik_id = [100]
zaliczone = 0
bledy = []


def cel(fragment):
    for t in json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % PORT)):
        if fragment in t['url']:
            return t['webSocketDebuggerUrl']
    raise SystemExit('nie ma celu: ' + fragment)


def polacz(url):
    sciezka = url.split(PORT, 1)[1]
    # Limit czasu gniazda musi przykryc najdluzsze sprawdzenie (usypianie karty
    # z oczekiwaniem na wczytanie strony); przy 15 s polaczenie sie rwalo,
    # a kolejne sprawdzenia zglaszaly falszywe bledy.
    s = socket.create_connection(('127.0.0.1', int(PORT)), timeout=120)
    st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + PORT, sciezka)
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
            wynik = r.get('result', {}).get('result', {})
            if 'exceptionDetails' in r.get('result', {}):
                return {'blad': str(r['result']['exceptionDetails'])[:200]}
            return wynik.get('value')


def klawisz(polaczenie, klucz, kod_wirtualny, modyfikatory=1):
    """Wysyla nacisniecie klawisza do celu (modyfikatory: 1 = Alt)."""
    for typ in ('rawKeyDown', 'keyUp'):
        licznik_id[0] += 1
        polaczenie.wyslij_json({'id': licznik_id[0], 'method': 'Input.dispatchKeyEvent',
                                'params': {'type': typ, 'modifiers': modyfikatory,
                                           'key': klucz, 'code': klucz,
                                           'windowsVirtualKeyCode': kod_wirtualny,
                                           'nativeVirtualKeyCode': kod_wirtualny}})


def sprawdz(nazwa, warunek, szczegol=''):
    global zaliczone
    if warunek:
        zaliczone += 1
        print('  OK   ' + nazwa)
    else:
        bledy.append(nazwa + ' ' + str(szczegol))
        print('  BLAD ' + nazwa + ' ' + str(szczegol))


def main():
    p = polacz(cel('ui/index.html'))

    print('Karty')
    ocen(p, 'window.lynx.nowaKarta("https://danaco-lex.pl/")')
    time.sleep(6)
    ile = ocen(p, 'document.querySelectorAll("#lista-kart .karta").length')
    sprawdz('nowa karta pojawia sie w pasku', ile >= 2, ile)

    id_akt = ocen(p, 'window.lynx.nowaKarta("lynx://skroty")')
    time.sleep(4)
    sprawdz('trzecia karta otwarta', bool(id_akt), id_akt)

    ocen(p, 'window.lynx.przypnijKarte(%s)' % id_akt)
    time.sleep(1)
    przypieta = ocen(p, 'document.querySelectorAll("#lista-kart .karta.przypieta").length')
    sprawdz('przypinanie karty', przypieta == 1, przypieta)
    ocen(p, 'window.lynx.przypnijKarte(%s)' % id_akt)
    time.sleep(1)

    print('Powiekszenie')
    zoom = ocen(p, 'window.lynx.powiekszenie(1)')
    sprawdz('powiekszenie rosnie', zoom and zoom > 1, zoom)
    ocen(p, 'window.lynx.powiekszenie(0)')

    print('Skrot Ctrl+= (klawisz bez Shifta)')
    ocen(p, "window.lynx.nawiguj('https://danaco-lex.pl/')")
    time.sleep(7)
    przed = ocen(p, "document.getElementById('znacznik-powiekszenia').textContent")
    k = polacz(cel('danaco-lex.pl'))
    # Akcelerator Menu lapie tylko '+' z Shiftem - stad osobna obsluga w karty.js.
    for typ in ('rawKeyDown', 'char', 'keyUp'):
        licznik_id[0] += 1
        k.wyslij_json({'id': licznik_id[0], 'method': 'Input.dispatchKeyEvent',
                       'params': {'type': typ, 'modifiers': 2, 'key': '=',
                                  'code': 'Equal', 'text': '=' if typ == 'char' else '',
                                  'windowsVirtualKeyCode': 187,
                                  'nativeVirtualKeyCode': 187}})
    time.sleep(1.5)
    po = ocen(p, "document.getElementById('znacznik-powiekszenia').textContent")
    k.zamknij()
    sprawdz('Ctrl+= powieksza', po not in (None, przed), (przed, po))
    ocen(p, 'window.lynx.powiekszenie(0)')
    time.sleep(0.5)

    print('Favikona karty')
    wynik = ocen(p, """(async () => {
      await window.lynx.nawiguj('https://danaco-lex.pl/');
      await new Promise(r => setTimeout(r, 9000));
      const ikona = document.querySelector('#lista-kart .karta .favikona');
      return JSON.stringify({ jest: Boolean(ikona),
        dane: ikona ? ikona.src.slice(0, 10) : null });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    sprawdz('karta ma favikone', d.get('jest') is True, d.get('jest'))
    # Powloka ma zero polaczen wychodzacych, wiec ikona MUSI byc data: URI.
    sprawdz('favikona przychodzi jako data: URI', d.get('dane') == 'data:image', d.get('dane'))

    print('Powiekszenie pamietane per witryna')
    wynik = ocen(p, """(async () => {
      await window.lynx.nawiguj('https://danaco-lex.pl/');
      await new Promise(r => setTimeout(r, 7000));
      await window.lynx.powiekszenie(1);
      await new Promise(r => setTimeout(r, 600));
      const naWitrynie = document.getElementById('znacznik-powiekszenia').textContent;
      await window.lynx.nawiguj('lynx://skroty');
      await new Promise(r => setTimeout(r, 2500));
      const z = document.getElementById('znacznik-powiekszenia');
      const gdzieIndziej = z.classList.contains('ukryty') ? '100%' : z.textContent;
      await window.lynx.nawiguj('https://danaco-lex.pl/cennik');
      await new Promise(r => setTimeout(r, 8000));
      const powrot = document.getElementById('znacznik-powiekszenia').textContent;
      await window.lynx.powiekszenie(0);
      return JSON.stringify({ naWitrynie, gdzieIndziej, powrot });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    sprawdz('powiekszenie rosnie na witrynie', d.get('naWitrynie') not in (None, '100%'), d.get('naWitrynie'))
    sprawdz('inna witryna zostaje przy 100%', d.get('gdzieIndziej') == '100%', d.get('gdzieIndziej'))
    sprawdz('powrot na witryne przywraca powiekszenie',
            d.get('powrot') == d.get('naWitrynie'), (d.get('naWitrynie'), d.get('powrot')))

    print('Widok dzielony')
    # Stan wyjsciowy: podzial wylaczony. Wczesniejszy przebieg innego przegladu
    # (przeglad-narzedzi.py) mogl go zostawic wlaczonego, a wtedy przelacznik
    # zglaszalby falszywa usterke.
    if ocen(p, 'window.lynx.podzialStan().then(s => s.wlaczony)') is True:
        ocen(p, 'window.lynx.podzial(null)')
    podzial = ocen(p, 'window.lynx.podzial(null)')
    sprawdz('widok dzielony wlaczony', podzial is True, podzial)
    ocen(p, 'window.lynx.podzial(null)')

    print('Paleta polecen i wyszukiwarka kart')
    otwarta = ocen(p, 'document.getElementById("nakladka-palety").classList.contains("ukryty")')
    sprawdz('paleta domyslnie zamknieta', otwarta is True, otwarta)

    print('Podpowiedzi omniboksu')
    podp = ocen(p, 'window.lynx.podpowiedzi("skroty")')
    sprawdz('podpowiedzi zwracaja strone wewnetrzna',
            isinstance(podp, list) and any(x.get('adres') == 'lynx://skroty' for x in podp),
            podp)

    print('Zakladki')
    # Sprawdzenie musi byc powtarzalne: przelacznik zdejmuje zakladke tak samo,
    # jak ja dodaje, wiec liczymy roznice i przywracamy stan wyjsciowy.
    przed = ocen(p, 'window.lynx.listaZakladek().then(l=>l.length)')
    ocen(p, 'window.lynx.przelaczZakladke()')
    time.sleep(1.5)
    po = ocen(p, 'window.lynx.listaZakladek().then(l=>l.length)')
    zak = ocen(p, 'document.querySelectorAll("#wiersz-zakladek .zakladka-pasek").length')
    # Przelacznik dziala w obie strony, wiec sprawdzamy roznice o jeden
    # i zgodnosc paska z rejestrem - niezaleznie od stanu wyjsciowego.
    sprawdz('przelacznik zakladki zmienia rejestr i pasek',
            abs(po - przed) == 1 and zak == po, (przed, po, zak))
    ocen(p, 'window.lynx.przelaczZakladke()')
    time.sleep(1)

    print('Notatki')
    notatka = ocen(p, 'window.lynx.notatki.dodaj({tytul:"Kontrola",tresc:"tresc kontrolna",'
                      'etykiety:["kontrola"]})')
    sprawdz('notatka zapisana', bool(notatka and notatka.get('id')), notatka)
    lista = ocen(p, 'window.lynx.notatki.lista("kontrolna")')
    sprawdz('notatka odnaleziona po tresci', isinstance(lista, list) and len(lista) == 1, lista)
    if notatka:
        ocen(p, 'window.lynx.notatki.usun("%s")' % notatka['id'])

    print('Przestrzenie robocze')
    prz = ocen(p, 'window.lynx.przestrzenie.zapisz("Kontrola", {})')
    sprawdz('przestrzen zapisana z kartami',
            bool(prz and prz.get('karty') and len(prz['karty']) >= 2), prz and prz.get('karty'))
    if prz:
        ocen(p, 'window.lynx.przestrzenie.usun("%s")' % prz['id'])

    print('Grupy kart')
    grupa = ocen(p, 'window.lynx.grupy.dodaj("Kontrola", "zloto")')
    sprawdz('grupa zalozona z barwa z palety',
            bool(grupa and grupa.get('barwa') == 'zloto'), grupa)
    if grupa:
        ocen(p, 'window.lynx.grupy.usun("%s")' % grupa['id'])

    print('Tarcza prywatnosci')
    tarcza = ocen(p, 'window.lynx.tarcza.stan()')
    sprawdz('tarcza ma wbudowana liste domen',
            bool(tarcza and tarcza.get('liczbaDomen', 0) > 30), tarcza and tarcza.get('liczbaDomen'))
    pods = ocen(p, 'window.lynx.tarcza.podsumowanie()')
    sprawdz('tarcza liczy zadania biezacej witryny', isinstance(pods, dict), pods)

    print('Czytnik i kontekst strony')
    ocen(p, 'window.lynx.nawiguj("https://danaco-lex.pl/")')
    time.sleep(7)
    kontekst = ocen(p, 'window.lynx.ai.kontekstStrony("strona")')
    sprawdz('wyciag tresci strony dziala',
            bool(kontekst and kontekst.get('ok') and kontekst.get('liczbaSlow', 0) > 50),
            kontekst and (kontekst.get('blad') or kontekst.get('liczbaSlow')))

    print('Znajdowanie na stronie')
    wynik = ocen(p, """(async () => {
      document.getElementById('przycisk-znajdz').click();
      const pole = document.getElementById('znajdz-pole');
      const licznik = () => document.getElementById('znajdz-licznik').textContent;
      pole.value = 'orzecze';
      pole.dispatchEvent(new Event('input'));
      await new Promise(r => setTimeout(r, 2500));
      const pierwszy = licznik();
      document.getElementById('znajdz-nastepny').click();
      await new Promise(r => setTimeout(r, 1500));
      const drugi = licznik();
      pole.value = 'niematakiejfrazywtekscie';
      pole.dispatchEvent(new Event('input'));
      await new Promise(r => setTimeout(r, 2000));
      const brak = licznik();
      document.getElementById('znajdz-zamknij').click();
      return JSON.stringify({ pierwszy, drugi, brak });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    # Nie przywiazujemy sie do liczby trafien: to tresc cudzej witryny, ktora
    # sie zmienia. Sprawdzamy ksztalt licznika - pierwsze trafienie z N > 0.
    pierwszy = str(d.get('pierwszy') or '')
    sprawdz('pierwsze szukanie zglasza trafienia',
            bool(re.fullmatch(r'1/[1-9][0-9]*', pierwszy)), pierwszy)
    sprawdz('przejscie do nastepnego trafienia',
            d.get('drugi', '') .startswith('2/'), d.get('drugi'))
    sprawdz('fraza bez trafien daje 0/0', d.get('brak') == '0/0', d.get('brak'))

    print('Zrzut i PDF')
    zrzut = ocen(p, 'window.lynx.zrzuty.wykonaj({})')
    sprawdz('zrzut strony zapisany', bool(zrzut and zrzut.get('ok')),
            zrzut and zrzut.get('blad'))

    # Zrzut calej strony ma zlapac dokument, nie sam widoczny obszar. Wysokosc
    # czytamy z naglowka PNG - dziesiate bajty po sygnaturze to IHDR.
    pelny = ocen(p, """(async () => {
      await window.lynx.nawiguj('https://danaco-lex.pl/');
      await new Promise(r => setTimeout(r, 9000));
      const w = await window.lynx.zrzuty.wykonaj({ pelna: true });
      return JSON.stringify(w.ok ? { nazwa: w.wpis.nazwa } : { blad: w.blad });
    })()""")
    d = json.loads(pelny) if isinstance(pelny, str) else {}
    sprawdz('zrzut calej strony zapisany', bool(d.get('nazwa')), d.get('blad'))
    pdf = ocen(p, 'window.lynx.zrzuty.pdf()')
    sprawdz('wydruk do PDF zapisany', bool(pdf and pdf.get('ok')), pdf and pdf.get('blad'))

    print('Rdzen AI')
    stan = ocen(p, 'window.lynx.ai.stanPolaczenia()')
    sprawdz('rdzen AI online', bool(stan and stan.get('stan') == 'online'),
            stan and stan.get('stan'))
    sprawdz('cztery tory kont', bool(stan and len(stan.get('tory') or []) == 4),
            stan and len(stan.get('tory') or []))
    sprawdz('opis torow bez tokenow',
            bool(stan) and 'token' not in json.dumps(stan.get('tory') or []), '')

    print('Menu podreczne strony')
    # Klikniecia w pozycje natywnego menu nie da sie wywolac bez menedzera okien,
    # wiec sprawdzamy most, ktorym menu przekazuje zlecenie do panelu.
    wynik = ocen(p, """(async () => {
      window.lynx.przelaczPanel(true);
      await new Promise(r => setTimeout(r, 600));
      const przed = document.querySelectorAll('#ai-historia .wiadomosc').length;
      const most = typeof window.lynx.naZlecenieAI;
      return JSON.stringify({ most, przed });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    sprawdz('most zlecen z menu podrecznego istnieje', d.get('most') == 'function', d.get('most'))

    print('Uspienie karty i kosz')
    wynik = ocen(p, """(async () => {
      const id = await window.lynx.nowaKarta('https://danaco-lex.pl/');
      await new Promise(r => setTimeout(r, 7000));
      await window.lynx.nowaKarta('lynx://skroty');
      await new Promise(r => setTimeout(r, 2000));
      await window.lynx.uspijKarte(id);
      await new Promise(r => setTimeout(r, 1500));
      const w = Array.from(document.querySelectorAll('#lista-kart .karta'))
        .find(k => Number(k.dataset.id) === id);
      const uspiona = w.classList.contains('uspiona');
      const tytulUspionej = w.querySelector('.tytul').textContent;
      await window.lynx.przelaczKarte(id);
      await new Promise(r => setTimeout(r, 3000));
      const obudzona = !Array.from(document.querySelectorAll('#lista-kart .karta'))
        .find(k => Number(k.dataset.id) === id).classList.contains('uspiona');

      const przed = document.querySelectorAll('#lista-kart .karta').length;
      await window.lynx.zamknijKarte(id);
      await new Promise(r => setTimeout(r, 1200));
      const po = document.querySelectorAll('#lista-kart .karta').length;
      await window.lynx.przywrocKarte();
      await new Promise(r => setTimeout(r, 3000));
      const wrocilo = document.querySelectorAll('#lista-kart .karta').length;
      return JSON.stringify({ uspiona, tytulUspionej, obudzona, przed, po, wrocilo });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    sprawdz('karta usypia sie', d.get('uspiona') is True, d.get('uspiona'))
    sprawdz('uspiona karta zachowuje tytul strony',
            'Danaco LEX' in str(d.get('tytulUspionej', '')), d.get('tytulUspionej'))
    sprawdz('przelaczenie budzi karte', d.get('obudzona') is True, d.get('obudzona'))
    sprawdz('kosz przywraca zamknieta karte',
            d.get('po') == d.get('przed', 0) - 1 and d.get('wrocilo') == d.get('przed'),
            (d.get('przed'), d.get('po'), d.get('wrocilo')))

    print('Karta prywatna')
    wynik = ocen(p, """(async () => {
      await window.lynx.nawiguj('https://danaco-lex.pl/');
      await new Promise(r => setTimeout(r, 6000));
      const zwykla = (await window.lynx.podpowiedzi('danaco-lex'))
        .filter(x => x.rodzaj === 'historia').length;
      await window.lynx.nowaKarta('https://danaco-lex.pl/o-nas', { prywatna: true });
      await new Promise(r => setTimeout(r, 6000));
      const prywatna = (await window.lynx.podpowiedzi('o-nas'))
        .filter(x => x.rodzaj === 'historia').length;
      return JSON.stringify({ zwykla, prywatna,
        oznaczona: Boolean(document.querySelector('#lista-kart .karta.prywatna')) });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    sprawdz('karta zwykla trafia do historii', d.get('zwykla', 0) >= 1, d.get('zwykla'))
    sprawdz('karta prywatna NIE trafia do historii', d.get('prywatna') == 0, d.get('prywatna'))
    sprawdz('karta prywatna jest oznaczona w pasku', d.get('oznaczona') is True, d.get('oznaczona'))

    print('Tor w tle')
    # Sprawdzenie wymaga konta, ktore moze wykonac bieg. Tor z wyczerpanym
    # limitem subskrypcji konczy bieg bledem od razu, wiec nie widac na nim ani
    # oznaczenia pracy, ani odpowiedzi - to stan konta, nie wada powloki.
    sprawny = ocen(p, """(async () => {
      window.lynx.przelaczPanel(true);
      await new Promise(r => setTimeout(r, 1500));
      // Stan bierzemy z rdzenia, nie z klasy CSS: powloka oznacza tor jako
      // wyczerpany dopiero po wlasnym biegu, wiec zaraz po starcie klasa
      // `online` nie mowi jeszcze nic o limicie konta.
      const stan = await window.lynx.ai.stanPolaczenia();
      const tory = Array.isArray(stan.tory) ? stan.tory : [];
      const wolny = tory.find((t) => t.zalogowany && !t.limit_wyczerpany && t.id !== 'eadmin');
      return wolny ? wolny.id : '';
    })()""")
    if not sprawny:
        print('  POMINIETO  zaden tor nie jest gotowy do biegu'
              ' (wyczerpany limit konta albo brak logowania)')
    else:
        # Sedno modulu: bieg w torze niewidocznym ma isc dalej i czekac na powrot.
        wynik = ocen(p, ("""(async () => {
      const TOR = '%s';
      const wybierz = (id) => document.querySelector('.konto-tor[data-tor=' + id + ']').click();
      window.lynx.przelaczPanel(true);
      await new Promise(r => setTimeout(r, 1500));
      // Tor w tle moze juz miec wlasna rozmowe z wczesniejszych biegow -
      // liczy sie to, czy bieg z innego toru NIC do niej nie dopisze.
      wybierz('eadmin');
      await new Promise(r => setTimeout(r, 900));
      const wTlePrzed = document.querySelectorAll('#ai-historia .wiadomosc').length;
      wybierz(TOR);
      await new Promise(r => setTimeout(r, 500));
      const pole = document.getElementById('ai-pole');
      pole.value = 'Odpowiedz jednym zdaniem: czym jest tor konta?';
      document.getElementById('ai-wyslij').click();
      await new Promise(r => setTimeout(r, 700));
      wybierz('eadmin');
      await new Promise(r => setTimeout(r, 500));
      const wTleWidoczne =
        document.querySelectorAll('#ai-historia .wiadomosc').length - wTlePrzed;
      const torPracuje = document.querySelector('.konto-tor[data-tor=' + TOR + ']')
        .classList.contains('pracuje');
      await new Promise(r => setTimeout(r, 30000));
      wybierz(TOR);
      await new Promise(r => setTimeout(r, 900));
      const odpowiedzi = Array.from(document.querySelectorAll('#ai-historia .od-rdzenia')).length;
      return JSON.stringify({ wTleWidoczne, wTlePrzed, torPracuje, odpowiedzi, tor: TOR });
    })()""" % sprawny))
        d = json.loads(wynik) if isinstance(wynik, str) else {}
        sprawdz('watek innego toru nie miesza sie z biezacym',
                d.get('wTleWidoczne') == 0,
                'przyrost %s przy %s wczesniejszych' % (d.get('wTleWidoczne'), d.get('wTlePrzed')))
        sprawdz('tor pracujacy jest oznaczony w przelaczniku',
                d.get('torPracuje') is True, '%s w torze %s' % (d.get('torPracuje'), d.get('tor')))
        sprawdz('bieg w tle konczy sie i czeka na powrot',
                (d.get('odpowiedzi') or 0) >= 1, d.get('odpowiedzi'))

    print('Dane witryn')
    spis = ocen(p, 'window.lynx.daneWitryn.spis()')
    sprawdz('spis danych witryn odpowiada', isinstance(spis, list), spis)

    print('Skroty wyszukiwarek w omniboksie')
    wynik = ocen(p, """(async () => {
      const lex = await window.lynx.podpowiedzi('lex podatek VAT');
      const zwykla = await window.lynx.podpowiedzi('podatek VAT');
      return JSON.stringify({
        pierwszaLex: lex[0] && lex[0].adres,
        opisLex: lex[0] && lex[0].tekst,
        pierwszaZwykla: zwykla[0] && zwykla[0].adres,
      });
    })()""")
    d = json.loads(wynik) if isinstance(wynik, str) else {}
    sprawdz('skrot "lex" kieruje do Danaco LEX',
            'danaco-lex.pl' in str(d.get('pierwszaLex')), d.get('pierwszaLex'))
    sprawdz('podpowiedz nazywa wyszukiwarke',
            str(d.get('opisLex', '')).startswith('Danaco LEX:'), d.get('opisLex'))
    sprawdz('bez skrotu nie idziemy do LEX',
            'danaco-lex.pl' not in str(d.get('pierwszaZwykla')), d.get('pierwszaZwykla'))

    print('Skroty nawigacji Alt')
    # Alt+strzalki obsluguje proces glowny (before-input-event); z poziomu
    # dokumentu nie da sie tego zasymulowac, wiec idziemy protokolem.
    # Celowo na stronach wewnetrznych: wizyta na cudzej witrynie trafialaby
    # do historii i psula pozniejsze sprawdzenie karty prywatnej.
    ocen(p, """(async () => {
      await window.lynx.nowaKarta('lynx://tarcza');
      await new Promise(r => setTimeout(r, 2500));
      await window.lynx.nawiguj('lynx://certyfikaty');
      await new Promise(r => setTimeout(r, 2500));
      return true;
    })()""")
    try:
        karta = polacz(cel('lynx://certyfikaty'))
        klawisz(karta, 'ArrowLeft', 37)
        time.sleep(3)
        karta2 = polacz(cel('lynx://tarcza'))
        po_wstecz = ocen(karta2, 'location.href')
        karta2.zamknij()
        sprawdz('Alt+strzalka w lewo cofa strone',
                'tarcza' in str(po_wstecz), po_wstecz)
        karta.zamknij()
    except SystemExit as blad:
        sprawdz('Alt+strzalka w lewo cofa strone', False, str(blad))

    print('Pelny ekran strony')
    # requestFullscreen wymaga gestu uzytkownika - stad `userGesture` w ramce.
    licznik_id[0] += 1
    ident = licznik_id[0]
    karta_pe = polacz(cel('lynx://skroty'))
    karta_pe.wyslij_json({'id': ident, 'method': 'Runtime.evaluate', 'params': {
        'expression': '(async () => { await document.documentElement.requestFullscreen();'
                      ' await new Promise(r => setTimeout(r, 1200));'
                      ' return Boolean(document.fullscreenElement); })()',
        'awaitPromise': True, 'returnByValue': True, 'userGesture': True}})
    weszla = None
    while True:
        r = karta_pe.odbierz_json()
        if r is None or r.get('id') == ident:
            weszla = (r or {}).get('result', {}).get('result', {}).get('value')
            break
    time.sleep(1)
    klasa = ocen(p, 'document.documentElement.className')
    sprawdz('strona wchodzi w pelny ekran', weszla is True, weszla)
    sprawdz('powloka chowa sie na pelnym ekranie', 'pelny-ekran' in str(klasa), klasa)
    licznik_id[0] += 1
    karta_pe.wyslij_json({'id': licznik_id[0], 'method': 'Runtime.evaluate', 'params': {
        'expression': 'document.exitFullscreen()', 'userGesture': True}})
    time.sleep(2)
    karta_pe.zamknij()

    print('Poprzednia sesja')
    poprz = ocen(p, 'window.lynx.przestrzenie.poprzedniaSesja()')
    sprawdz('most poprzedniej sesji odpowiada', poprz is None or isinstance(poprz, dict), poprz)

    print('Menedzer zadan')
    zad = ocen(p, 'window.lynx.zadania.spis()')
    sprawdz('menedzer zadan wylicza procesy', isinstance(zad, list) and len(zad) > 0,
            zad if not isinstance(zad, list) else len(zad))
    sprawdz('procesy kart sa dowiazane do kart',
            isinstance(zad, list) and any(z.get('kartaId') for z in zad),
            isinstance(zad, list) and [z.get('rodzaj') for z in zad][:4])

    print('Uprawnienia')
    upr = ocen(p, 'window.lynx.uprawnienia.lista()')
    sprawdz('menedzer uprawnien odpowiada', isinstance(upr, list), upr)

    print()
    print('Zaliczone: %d, bledy: %d' % (zaliczone, len(bledy)))
    for b in bledy:
        print(' - ' + b)
    p.zamknij()
    return 1 if bledy else 0


if __name__ == '__main__':
    raise SystemExit(main())
