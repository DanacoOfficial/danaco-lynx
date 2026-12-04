# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Wiersz polecenia trwałej sesji Claude z miejsca Code CLI (`danaco-code-cli command <projekt>/<miejsce>`).

Program, model, narzędzia, tryb uprawnień, ustawienia (`--settings`) i zmienne środowiska pochodzą z konfiguracji złożonej miejsca
w `danaco-config` (rodzaj `asystent-aplikacji`). Aplikacja dokłada tylko to, co zależy od sesji: tryb strumieniowy wejścia, plik
instrukcji, identyfikator sesji do wznowienia, katalogi dodatkowe oraz katalog konfiguracji i token konta. Gdy polecenia miejsca nie
da się pobrać, sesja nie startuje: aplikacja nie ma drugiej, zapasowej konfiguracji ani programu z `PATH`.
"""

import json
import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

CODE_CLI = os.environ.get('DANACO_CODE_CLI', '/usr/local/sbin/danaco-code-cli')
CZAS_POLECENIA_S = 20.0
MAKS_POWODU = 300
PREFIKS_BLEDU = 'danaco-code-cli: '
ZMIENNA_KATALOGU_KONFIGURACJI = 'CLAUDE_CONFIG_DIR'
# Instrukcję i sesję ustawia aplikacja; w poleceniu miejsca oznaczałyby drugie źródło (tresc.zrodlo: aplikacja).
ARGUMENTY_APLIKACJI = ('--system-prompt-file', '--system-prompt', '--append-system-prompt', '--session-id', '--resume', '--continue')
# Fragmenty częściowe odpowiedzi nie są używane przez aplikację; bez nich kolejka zdarzeń nie rośnie o strumień deltas.
ARGUMENTY_POMIJANE_W_SESJI = ('--include-partial-messages',)
WZOR_MIEJSCA = re.compile(r'^[a-z0-9][a-z0-9-]{0,62}/[a-z0-9][a-z0-9-]{0,62}$')


class BladMiejsca(Exception):
    """Konfiguracja miejsca jest niedostępna albo niepoprawna; komunikat nie zawiera sekretów."""


@dataclass(frozen=True)
class PolecenieMiejsca:
    miejsce: str
    program: str
    argumenty: tuple
    zmienne: tuple

    def argument(self, nazwa: str):
        """Wartość flagi z argumentów (`--model x` daje `x`); None, gdy flagi nie ma."""
        if nazwa not in self.argumenty:
            return None
        indeks = self.argumenty.index(nazwa) + 1
        return self.argumenty[indeks] if indeks < len(self.argumenty) else None

    @property
    def model(self):
        return self.argument('--model')

    @property
    def katalog(self) -> str:
        """Katalog konfiguracji złożonej miejsca (ustawienia, MCP)."""
        return str(Path(self.argument('--settings')).parent)

    def argumenty_trwalej_sesji(self) -> list:
        """Argumenty miejsca dla jednego długożyjącego procesu przyjmującego kolejne tury: po `-p` dochodzi
        `--input-format stream-json`; fragmenty częściowe odpowiedzi są pomijane."""
        reszta = [a for a in self.argumenty[1:] if a not in ARGUMENTY_POMIJANE_W_SESJI]
        return ['-p', '--input-format', 'stream-json', *reszta]

    def zmienne_biegu(self) -> dict:
        """Zmienne miejsca bez pól do uzupełnienia przez uruchomienie (`<…>`); katalog konfiguracji ustawia aplikacja."""
        return {k: v for k, v in self.zmienne if not v.startswith('<')}


def _blad(miejsce: str, opis: str) -> BladMiejsca:
    return BladMiejsca(f'konfiguracja Code CLI miejsca {miejsce} jest niepoprawna: {opis}')


def z_danych(dane, miejsce: str) -> PolecenieMiejsca:
    """Sprawdza wynik `danaco-code-cli command` i zwraca go jako `PolecenieMiejsca`."""
    if not isinstance(dane, dict):
        raise _blad(miejsce, 'wynik nie jest obiektem JSON')
    program, argumenty, zmienne = dane.get('program'), dane.get('argumenty'), dane.get('zmienne')
    if not isinstance(program, str) or not os.path.isabs(program):
        raise _blad(miejsce, 'brak bezwzględnej ścieżki programu')
    if not isinstance(argumenty, list) or not all(isinstance(a, str) for a in argumenty):
        raise _blad(miejsce, 'argumenty nie są listą tekstów')
    if not isinstance(zmienne, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in zmienne.items()):
        raise _blad(miejsce, 'zmienne nie są słownikiem tekstów')
    if dane.get('tryb') == 'nakladka':
        raise _blad(miejsce, 'miejsce jest nakładką, a aplikacja oczekuje pełnego profilu (rodzaj asystent-aplikacji)')
    sporne = sorted(set(argumenty) & set(ARGUMENTY_APLIKACJI))
    if sporne:
        raise _blad(miejsce, f'argumenty {", ".join(sporne)} ustawia aplikacja (tresc.zrodlo: aplikacja)')
    nieustawione = sorted(k for k, v in zmienne.items() if v.startswith('<') and k != ZMIENNA_KATALOGU_KONFIGURACJI)
    if nieustawione:
        raise _blad(miejsce, f'zmienne bez wartości, których aplikacja nie ustawia: {", ".join(nieustawione)}')
    if argumenty[:1] != ['-p']:
        raise _blad(miejsce, 'argumenty nie zaczynają się od -p (tryb bezinterakcyjny)')
    polecenie = PolecenieMiejsca(miejsce, program, tuple(argumenty), tuple(sorted(zmienne.items())))
    if not polecenie.argument('--settings'):
        raise _blad(miejsce, 'brak argumentu --settings (pliku ustawień miejsca)')
    if not os.access(program, os.X_OK):
        raise BladMiejsca(f'program Claude Code miejsca {miejsce} ({program}) nie istnieje albo nie jest wykonywalny')
    return polecenie


def _powod(tekst: str) -> str:
    wiersze = [w.strip() for w in tekst.splitlines() if w.strip()]
    return (wiersze[-1] if wiersze else 'brak opisu błędu').removeprefix(PREFIKS_BLEDU)[:MAKS_POWODU]


def wczytaj(miejsce: str, code_cli: str = '', uruchom=subprocess.run) -> PolecenieMiejsca:
    """Pobiera wiersz polecenia miejsca; każdy problem kończy się `BladMiejsca`."""
    code_cli = code_cli or CODE_CLI
    if not WZOR_MIEJSCA.match(miejsce):
        raise _blad(miejsce, 'nazwa miejsca nie ma postaci projekt/miejsce')
    try:
        wynik = uruchom([code_cli, 'command', miejsce], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                        stdin=subprocess.DEVNULL, timeout=CZAS_POLECENIA_S, check=False,
                        env={'PATH': '/usr/local/bin:/usr/bin:/bin', 'LC_ALL': 'C.UTF-8'})
    except FileNotFoundError as blad:
        raise BladMiejsca(f'brak polecenia {code_cli}, z którego aplikacja bierze konfigurację Code CLI') from blad
    except subprocess.TimeoutExpired as blad:
        raise BladMiejsca(f'{code_cli} nie podało konfiguracji miejsca {miejsce} w ciągu {CZAS_POLECENIA_S:g} s') from blad
    except OSError as blad:
        raise BladMiejsca(f'nie udało się uruchomić {code_cli} ({blad.strerror})') from blad
    if wynik.returncode != 0:
        raise BladMiejsca(f'konfiguracja Code CLI miejsca {miejsce} jest niedostępna: '
                          + _powod(wynik.stderr.decode('utf-8', errors='replace')))
    try:
        dane = json.loads(wynik.stdout)
    except ValueError as blad:
        raise _blad(miejsce, 'wynik nie jest poprawnym JSON') from blad
    return z_danych(dane, miejsce)
