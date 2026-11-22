#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy konfiguracji torów z miejsca Code CLI lynx/ai: adapter polecenia, wiersz polecenia silnika, środowisko toru.

Uruchomienie: python3 -m unittest test_miejsce  (bez uruchamiania Claude i bez sieci)
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import miejsce_code_cli as m  # noqa: E402
import silnik  # noqa: E402
import tor as modul_toru  # noqa: E402

TMP = tempfile.TemporaryDirectory()
PROGRAM = os.path.join(TMP.name, 'claude-produkcja')
with open(PROGRAM, 'w', encoding='utf-8') as f:
    f.write('#!/bin/sh\nexit 0\n')
os.chmod(PROGRAM, 0o755)
ARGUMENTY = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompts', 'none',
             '--disable-slash-commands', '--system-prompt-snapshot', 'off', '--model', 'claude-opus-5-5', '--setting-sources', '',
             '--settings', '/m/lynx-ai/ustawienia.json', '--tools', 'Read,Glob,Grep,WebSearch,ToolSearch',
             '--permission-mode', 'dontAsk', '--strict-mcp-config']
ZMIENNE = {'DISABLE_AUTOUPDATER': '1', 'DANACO_PROFILE': 'lynx/ai', 'CLAUDE_CONFIG_DIR': '<katalog konfiguracji miejsca>'}


def dane(**zmiany):
    wynik = {'miejsce': 'lynx/ai', 'program': PROGRAM, 'argumenty': list(ARGUMENTY), 'zmienne': dict(ZMIENNE), 'jednostka': ['User=admin']}
    wynik.update(zmiany)
    return wynik


def miejsce(**zmiany):
    return m.z_danych(dane(**zmiany), 'lynx/ai')


def uruchomienie(kod=0, stdout=b'', stderr=b'', wyjatek=None):
    def uruchom(polecenie, **opcje):
        uruchom.wywolania.append((polecenie, opcje))
        if wyjatek:
            raise wyjatek
        return subprocess.CompletedProcess(polecenie, kod, stdout, stderr)
    uruchom.wywolania = []
    return uruchom


class Adapter(unittest.TestCase):
    def test_poprawne_polecenie_i_argumenty_trwalej_sesji(self):
        p = miejsce()
        self.assertEqual((p.model, p.katalog), ('claude-opus-5-5', '/m/lynx-ai'))
        a = p.argumenty_trwalej_sesji()
        self.assertEqual(a[:4], ['-p', '--input-format', 'stream-json', '--output-format'])
        self.assertNotIn('--include-partial-messages', a)
        self.assertEqual(p.zmienne_biegu(), {'DISABLE_AUTOUPDATER': '1', 'DANACO_PROFILE': 'lynx/ai'})

    def test_odrzuca_niepoprawne_dane(self):
        przypadki = {
            'nie obiekt': [],
            'program względny': dane(program='claude'),
            'nakładka': dane(tryb='nakladka'),
            'instrukcja z miejsca': dane(argumenty=[*ARGUMENTY, '--system-prompt-file', 'x']),
            'sesja z miejsca': dane(argumenty=[*ARGUMENTY, '--resume', 'x']),
            'zmienna do uzupełnienia': dane(zmienne={'INNA': '<cos>'}),
            'brak -p na początku': dane(argumenty=ARGUMENTY[1:]),
            'brak ustawień': dane(argumenty=['-p', '--model', 'x']),
        }
        for nazwa, wejscie in przypadki.items():
            with self.subTest(nazwa), self.assertRaises(m.BladMiejsca):
                m.z_danych(wejscie, 'lynx/ai')

    def test_bledy_pobrania_maja_czytelny_opis(self):
        przypadki = {
            'kod błędu': (uruchomienie(1, stderr='danaco-code-cli: lynx/ai: brak konfiguracji złożonej\n'.encode()), 'brak konfiguracji złożonej'),
            'brak polecenia': (uruchomienie(wyjatek=FileNotFoundError()), 'brak polecenia'),
            'przekroczony czas': (uruchomienie(wyjatek=subprocess.TimeoutExpired('x', 20)), 'w ciągu 20 s'),
            'zły json': (uruchomienie(stdout=b'nie json'), 'poprawnym JSON'),
        }
        for nazwa, (u, fragment) in przypadki.items():
            with self.subTest(nazwa), self.assertRaises(m.BladMiejsca) as k:
                m.wczytaj('lynx/ai', '/usr/local/sbin/danaco-code-cli', u)
            self.assertIn(fragment, str(k.exception))

    def test_wywolanie_bez_wejscia_z_ograniczonym_srodowiskiem(self):
        u = uruchomienie(stdout=json.dumps(dane()).encode())
        m.wczytaj('lynx/ai', '/usr/local/sbin/danaco-code-cli', u)
        polecenie, opcje = u.wywolania[0]
        self.assertEqual(polecenie, ['/usr/local/sbin/danaco-code-cli', 'command', 'lynx/ai'])
        self.assertEqual((opcje['stdin'], set(opcje['env'])), (subprocess.DEVNULL, {'PATH', 'LC_ALL'}))


class SilnikZMiejsca(unittest.TestCase):
    def test_wiersz_polecenia(self):
        s = silnik.SilnikClaude('/praca', miejsce=miejsce(), system_prompt_file='/tmp/system-lynx.md', resume='sesja-1')
        w = s._zbuduj_wywolanie()
        self.assertEqual(w[:3], [PROGRAM, '-p', '--input-format'])
        self.assertEqual(w[w.index('--settings') + 1], '/m/lynx-ai/ustawienia.json')
        self.assertEqual(w[w.index('--system-prompt-file') + 1], '/tmp/system-lynx.md')
        self.assertEqual(w[w.index('--resume') + 1], 'sesja-1')
        for flaga in ('--model', '--settings', '--tools', '--permission-mode', '--setting-sources'):
            self.assertEqual(w.count(flaga), 1, flaga)

    def test_srodowisko_toru_ma_zmienne_miejsca_i_konto_toru(self):
        with mock.patch.dict(os.environ, {'CLAUDE_CODE_OAUTH_TOKEN': 'odziedziczony'}):
            env = silnik.srodowisko_claude('/profil/tor-core', None, miejsce().zmienne_biegu())
        self.assertEqual((env['DISABLE_AUTOUPDATER'], env['DANACO_PROFILE']), ('1', 'lynx/ai'))
        self.assertEqual(env['CLAUDE_CONFIG_DIR'], '/profil/tor-core')
        self.assertNotIn('CLAUDE_CODE_OAUTH_TOKEN', env)


class TorZMiejsca(unittest.TestCase):
    def tor(self):
        t = modul_toru.Tor({'id': 'core', 'katalog': os.path.join(TMP.name, 'profil-core')}, lambda *a: None, silnik='claude',
                           katalog_pracy=TMP.name, prompt_systemowy='/tmp/system-lynx.md')
        self.addCleanup(lambda: t._stop.set())
        return t

    def test_silnik_toru_dostaje_miejsce_i_zmienne(self):
        t = self.tor()
        with mock.patch.object(modul_toru.miejsce_code_cli, 'wczytaj', return_value=miejsce()) as wczytaj, \
                mock.patch.object(modul_toru, 'SilnikClaude') as klasa:
            klasa.return_value.zyje = False
            t._zapewnij_silnik()
        wczytaj.assert_called_once_with('lynx/ai')
        opcje = klasa.call_args[1]
        self.assertEqual((opcje['resume'], opcje['system_prompt_file']), (None, '/tmp/system-lynx.md'))
        self.assertEqual(opcje['env']['CLAUDE_CONFIG_DIR'], os.path.join(TMP.name, 'profil-core'))
        self.assertEqual(opcje['env']['DANACO_PROFILE'], 'lynx/ai')
        for usuniete in ('program', 'settings_file', 'model'):
            self.assertNotIn(usuniete, opcje)
        klasa.return_value.start.assert_called_once()

    def test_niedostepne_miejsce_jest_bledem_silnika_toru(self):
        t = self.tor()
        with mock.patch.object(modul_toru.miejsce_code_cli, 'wczytaj', side_effect=m.BladMiejsca('konfiguracja Code CLI miejsca lynx/ai jest niedostępna')), \
                mock.patch.object(modul_toru, 'SilnikClaude') as klasa:
            with self.assertRaises(modul_toru.BladSilnika) as k:
                t._zapewnij_silnik()
        self.assertIn('niedostępna', str(k.exception))
        klasa.assert_not_called()


if __name__ == '__main__':
    unittest.main()
