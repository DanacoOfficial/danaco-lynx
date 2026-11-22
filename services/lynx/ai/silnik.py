# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Silniki rdzenia e-Administratora — TRWAŁA sesja Claude Code oraz atrapa.

Dwa silniki o wspólnym interfejsie (RdzenEAdmin nie wie, którego używa):

  • SilnikClaude — JEDEN długożyjący proces `claude` przyjmujący KOLEJNE
    wiadomości przez stdin (tryb `--input-format stream-json`), tak jak
    sprawdzony klocek Huba `_eadmin_strumien.SesjaStrumieniowa`. To jest
    właśnie różnica względem obecnego mostu Huba, który jest JEDNOSTRZAŁOWY
    (nowy proces na każdą wiadomość). Tu proces trwa między połączeniami
    klientów; gdy padnie, następny bieg odtwarza go z `--resume <session_id>`.

  • SilnikAtrapa — bez `claude`; strumieniuje odpowiedź „na sucho”. Służy do
    testu protokołu WS, gdy uruchomienie `claude` jest niemożliwe (brak
    tokenu / limit subskrypcji) — co PoC ma wyraźnie odnotować.

Wspólny interfejs:
    start()                    — uruchamia silnik,
    wyslij(tekst)              — jedna tura użytkownika,
    kolejka: queue.Queue       — zdarzenia (typ, dane), patrz niżej,
    sesja: str | None          — id sesji Claude (do --resume),
    zyje: bool                 — czy silnik żyje,
    zamknij(timeout)           — zamknięcie.

Zdarzenia na kolejce (krotki (typ, dane)):
    ('init',      {'model','sesja','narzedzia','katalog'})
    ('text',      {'tekst': ...})        — fragment odpowiedzi asystenta
    ('myslenie',  {'tekst': ...})        — blok thinking
    ('narzedzie', {'nazwa','wejscie','id'})
    ('wynik',     <cały słownik result>) — KONIEC bieżącej tury
    ('surowe',    <cały słownik linii>)  — tylko SilnikClaude (ignorowane wyżej)
    ('stderr',    {'linia': ...})
    ('martwy',    {'kod': ...})          — proces zakończył się
"""
from __future__ import annotations

import json
import os
import queue
import subprocess
import threading
import time
from pathlib import Path
from typing import Optional

from miejsce_code_cli import PolecenieMiejsca


class BladSilnika(RuntimeError):
    """Błąd cyklu życia silnika."""


# ── środowisko procesu Claude (konto e-Administratora) ──────────────────────

def srodowisko_claude(config_dir: str, plik_tokenu: Optional[str] = None,
                      zmienne_miejsca: Optional[dict] = None) -> dict:
    """Buduje środowisko procesu `claude` na koncie e-Administratora.

    Wzoruje się na hub_eadmin._srodowisko_eadmin: nadpisuje CLAUDE_CONFIG_DIR
    (katalog z zapisanymi poświadczeniami `.credentials.json`) oraz — jeśli
    istnieje osobny plik `oauth-token` — CLAUDE_CODE_OAUTH_TOKEN. Token NIGDY
    nie jest logowany."""
    srod = dict(os.environ)
    srod.update(zmienne_miejsca or {})
    srod.setdefault('HOME', str(Path.home()))
    srod['CLAUDE_CONFIG_DIR'] = str(config_dir)
    token = None
    if plik_tokenu:
        try:
            token = (Path(plik_tokenu).read_text(encoding='utf-8').strip()
                     or None)
        except OSError:
            token = None
    if token:
        srod['CLAUDE_CODE_OAUTH_TOKEN'] = token
    else:
        # Nie zostawiamy odziedziczonego tokenu — poświadczenia bierze z
        # CLAUDE_CONFIG_DIR/.credentials.json.
        srod.pop('CLAUDE_CODE_OAUTH_TOKEN', None)
    return srod


# ── SilnikClaude: trwała sesja stream-json (adaptacja klocka Huba) ──────────

class SilnikClaude:
    """Jedna trwała sesja `claude` w trybie stream-json (wieloturowa)."""

    def __init__(
        self,
        katalog: str,
        *,
        miejsce: PolecenieMiejsca,
        system_prompt_file: Optional[str] = None,
        resume: Optional[str] = None,
        dodatkowe_katalogi: Optional[list[str]] = None,
        env: Optional[dict] = None,
    ) -> None:
        self.katalog = katalog
        self.miejsce = miejsce
        self.system_prompt_file = system_prompt_file
        self.resume = resume
        self.dodatkowe_katalogi = list(dodatkowe_katalogi or [])
        self.env = env

        self.proces: Optional[subprocess.Popen] = None
        self.kolejka: 'queue.Queue[tuple[str, object]]' = queue.Queue()
        self.sesja: Optional[str] = resume or None
        self._watek_out: Optional[threading.Thread] = None
        self._watek_err: Optional[threading.Thread] = None
        self._blokada_zapis = threading.Lock()
        self._zakonczony = threading.Event()
        self._kod_wyjscia: Optional[int] = None
        self.wywolanie: list[str] = []

    def _zbuduj_wywolanie(self) -> list[str]:
        # Program, model, narzędzia, tryb uprawnień, ustawienia i --strict-mcp-config daje miejsce Code CLI;
        # ŚWIADOMIE bez --mcp-config: rdzeń nie ładuje warsztatu narzędzi Huba (miejsce nie wybiera serwerów MCP).
        wyw = [self.miejsce.program, *self.miejsce.argumenty_trwalej_sesji()]
        if self.system_prompt_file:
            wyw += ['--system-prompt-file', self.system_prompt_file]
        if self.resume:
            wyw += ['--resume', self.resume]
        for kat in self.dodatkowe_katalogi:
            wyw += ['--add-dir', kat]
        return wyw

    def start(self) -> None:
        if self.proces is not None:
            raise BladSilnika('Sesja już wystartowana.')
        self.wywolanie = self._zbuduj_wywolanie()
        try:
            self.proces = subprocess.Popen(
                self.wywolanie, cwd=self.katalog, env=self.env,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE, text=True,
                encoding='utf-8', errors='replace', bufsize=1)
        except OSError as blad:
            raise BladSilnika(f'Uruchomienie procesu claude: {blad}') from blad
        self._watek_out = threading.Thread(
            target=self._czytaj_stdout, name='silnik-claude-out', daemon=True)
        self._watek_out.start()
        self._watek_err = threading.Thread(
            target=self._czytaj_stderr, name='silnik-claude-err', daemon=True)
        self._watek_err.start()

    def wyslij(self, tekst: str) -> None:
        """Wstrzykuje JEDNĄ wiadomość użytkownika (linia stream-json + flush)."""
        if self.proces is None:
            raise BladSilnika('Sesja niewystartowana.')
        if self._zakonczony.is_set() or self.proces.poll() is not None:
            raise BladSilnika('Proces claude nie żyje — nie można wysłać.')
        wiadomosc = {'type': 'user',
                     'message': {'role': 'user',
                                 'content': [{'type': 'text', 'text': tekst}]}}
        linia = json.dumps(wiadomosc, ensure_ascii=False) + '\n'
        with self._blokada_zapis:
            try:
                assert self.proces.stdin is not None
                self.proces.stdin.write(linia)
                self.proces.stdin.flush()
            except (BrokenPipeError, ValueError, OSError) as blad:
                raise BladSilnika(f'Zapis na stdin: {blad}') from blad

    def _czytaj_stdout(self) -> None:
        assert self.proces is not None and self.proces.stdout is not None
        try:
            for linia in self.proces.stdout:
                linia = linia.strip()
                if not linia:
                    continue
                try:
                    zd = json.loads(linia)
                except ValueError:
                    continue
                self.kolejka.put(('surowe', zd))
                self._mapuj(zd)
        finally:
            kod = self.proces.wait()
            self._kod_wyjscia = kod
            self._zakonczony.set()
            self.kolejka.put(('martwy', {'kod': kod}))

    def _czytaj_stderr(self) -> None:
        assert self.proces is not None and self.proces.stderr is not None
        try:
            for linia in self.proces.stderr:
                linia = linia.rstrip('\n')
                if linia:
                    self.kolejka.put(('stderr', {'linia': linia}))
        except (ValueError, OSError):
            pass

    def _mapuj(self, zd: dict) -> None:
        typ = zd.get('type')
        if typ == 'system' and zd.get('subtype') == 'init':
            self.sesja = zd.get('session_id') or self.sesja
            self.kolejka.put(('init', {
                'model': zd.get('model'),
                'sesja': self.sesja,
                'narzedzia': len(zd.get('tools') or []),
                'katalog': zd.get('cwd')}))
        elif typ == 'assistant':
            for blok in (zd.get('message') or {}).get('content') or []:
                if not isinstance(blok, dict):
                    continue
                if blok.get('type') == 'text' and blok.get('text'):
                    self.kolejka.put(('text', {'tekst': blok['text']}))
                elif blok.get('type') == 'thinking' and blok.get('thinking'):
                    self.kolejka.put(('myslenie', {'tekst': blok['thinking']}))
                elif blok.get('type') == 'tool_use':
                    self.kolejka.put(('narzedzie', {
                        'nazwa': str(blok.get('name') or 'narzędzie'),
                        'wejscie': blok.get('input'),
                        'id': str(blok.get('id') or '')}))
        elif typ == 'result':
            self.sesja = zd.get('session_id') or self.sesja
            self.kolejka.put(('wynik', zd))

    @property
    def zyje(self) -> bool:
        return (self.proces is not None
                and not self._zakonczony.is_set()
                and self.proces.poll() is None)

    def zamknij(self, timeout: float = 5.0) -> Optional[int]:
        if self.proces is None:
            return self._kod_wyjscia
        try:
            if self.proces.stdin and not self.proces.stdin.closed:
                with self._blokada_zapis:
                    self.proces.stdin.close()
        except (OSError, ValueError):
            pass
        try:
            self.proces.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            self.proces.terminate()
            try:
                self.proces.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                self.proces.kill()
                try:
                    self.proces.wait(timeout=timeout)
                except subprocess.TimeoutExpired:
                    pass
        self._kod_wyjscia = self.proces.returncode
        self._zakonczony.set()
        return self._kod_wyjscia


# ── SilnikAtrapa: strumień „na sucho” (test protokołu bez claude) ───────────

class SilnikAtrapa:
    """Udaje silnik: strumieniuje odpowiedź w kilku fragmentach i domyka turę.

    Interfejs identyczny jak SilnikClaude. Dla polecenia zawierającego „pong”
    odpowiada „PONG” (pod smoke-test). W innym wypadku echuje treść."""

    def __init__(self, katalog: str, *, resume: Optional[str] = None, **_):
        self.katalog = katalog
        self.kolejka: 'queue.Queue[tuple[str, object]]' = queue.Queue()
        self.sesja: Optional[str] = resume or 'atrapa-sesja-0001'
        self._zyje = False
        self._tura = 0

    def start(self) -> None:
        self._zyje = True
        self.kolejka.put(('init', {
            'model': 'atrapa', 'sesja': self.sesja,
            'narzedzia': 0, 'katalog': self.katalog}))

    def wyslij(self, tekst: str) -> None:
        if not self._zyje:
            raise BladSilnika('Atrapa niewystartowana.')
        self._tura += 1
        threading.Thread(target=self._odpowiedz, args=(tekst,),
                         daemon=True).start()

    def _odpowiedz(self, tekst: str) -> None:
        if 'pong' in (tekst or '').lower():
            fragmenty = ['PO', 'NG']
            pelna = 'PONG'
        else:
            skrot = (tekst or '').strip()[:80]
            fragmenty = ['[atrapa] ', 'echo: ', skrot]
            pelna = f'[atrapa] echo: {skrot}'
        for frag in fragmenty:
            time.sleep(0.05)
            self.kolejka.put(('text', {'tekst': frag}))
        self.kolejka.put(('wynik', {
            'type': 'result', 'subtype': 'success', 'is_error': False,
            'result': pelna, 'session_id': self.sesja,
            'num_turns': self._tura, 'total_cost_usd': 0.0}))

    @property
    def zyje(self) -> bool:
        return self._zyje

    def zamknij(self, timeout: float = 5.0) -> Optional[int]:
        self._zyje = False
        self.kolejka.put(('martwy', {'kod': 0}))
        return 0
