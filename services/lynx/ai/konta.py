# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Konta subskrypcyjne Danaco AI — cztery tory rdzenia przeglądarki Lynx.

Tor = jedno konto Claude = katalog `CLAUDE_CONFIG_DIR` (+ opcjonalny plik
`oauth-token` w tym katalogu). Układ katalogów jest ten sam, co w Danaco Hub
(`aplikacja/_subskrypcje.py`), dzięki czemu Lynx pracuje na tych samych
poświadczeniach, co e-Administrator — bez ponownego logowania i bez kopiowania
sekretów.

Poświadczeń nie czytamy: sprawdzamy wyłącznie ISTNIENIE plików i odczytujemy
adres e-mail konta, żeby operator wiedział, którym torem pracuje. Token nie
trafia do logów, do powitania ani do żadnej ramki protokołu.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

# Rejestr torów. Kolejność wyznacza układ przełącznika w panelu Lynx.
# `id` jest stabilnym identyfikatorem w protokole WS (pole `tor`).
TORY = [
    {
        'id': 'core',
        'etykieta': 'Core',
        'opis': 'Konto podstawowe platformy Danaco Core.',
        'katalog': str(Path.home() / '.claude'),
    },
    {
        'id': 'group',
        'etykieta': 'Group',
        'opis': 'Konto Danaco Holding Group.',
        'katalog': '/danaco-server/danaco-projects/danaco-pilot/environments/production/data/claude-profiles/eadmin-group',
    },
    {
        'id': 'eadmin',
        'etykieta': 'E-Admin',
        'opis': 'Konto e-Administratora (wspólne z Danaco Hub).',
        'katalog': '/danaco-server/danaco-projects/danaco-pilot/environments/production/data/claude-profiles/eadmin',
    },
    {
        'id': 'compl',
        'etykieta': 'Com.pl',
        'opis': 'Konto danacogroup.com.pl.',
        'katalog': '/danaco-server/danaco-projects/danaco-pilot/environments/production/data/claude-profiles/eadmin-dnacompl',
    },
]

# Rejestr uzupełniający: pozwala DODAĆ albo NADPISAĆ tor bez zmiany kodu.
PLIK_REJESTR = '/danaco-server/danaco-projects/danaco-lynx/environments/production/data/ai/config/tory.json'


def _email(katalog: str):
    """Zwraca oauthAccount.emailAddress profilu albo None. Czyta WYŁĄCZNIE e-mail."""
    for sciezka in (os.path.join(katalog, '.claude.json'),
                    os.path.normpath(katalog) + '.json'):
        try:
            with open(sciezka, 'r', encoding='utf-8') as fh:
                dane = json.load(fh)
        except (OSError, ValueError):
            continue
        try:
            adres = dane.get('oauthAccount', {}).get('emailAddress')
        except AttributeError:
            adres = None
        if adres:
            return adres
    return None


def _ma_poswiadczenie(katalog: str) -> bool:
    """True, gdy w katalogu jest `.credentials.json` ALBO `oauth-token`.

    Sam token roczny liczy się jako zalogowany — sprawdzamy tylko istnienie
    plików, treści nie czytamy."""
    return (os.path.isfile(os.path.join(katalog, '.credentials.json'))
            or os.path.isfile(os.path.join(katalog, 'oauth-token')))


def _wczytaj_rejestr() -> list:
    """Wpisy z PLIK_REJESTR; odporne na brak pliku i uszkodzony JSON."""
    try:
        with open(PLIK_REJESTR, 'r', encoding='utf-8') as fh:
            dane = json.load(fh)
    except (OSError, ValueError):
        return []
    return [w for w in dane if isinstance(w, dict) and w.get('id') and w.get('katalog')] \
        if isinstance(dane, list) else []


def definicje() -> list:
    """Zwraca definicje torów: wbudowane, nadpisane/uzupełnione rejestrem."""
    wynik = {t['id']: dict(t) for t in TORY}
    kolejnosc = [t['id'] for t in TORY]
    for wpis in _wczytaj_rejestr():
        ident = str(wpis['id'])
        if ident in wynik:
            wynik[ident].update({k: v for k, v in wpis.items() if k != 'id'})
        else:
            wynik[ident] = {
                'id': ident,
                'etykieta': str(wpis.get('etykieta') or ident),
                'opis': str(wpis.get('opis') or ''),
                'katalog': os.path.expanduser(str(wpis['katalog'])),
            }
            kolejnosc.append(ident)
    return [wynik[i] for i in kolejnosc]


def opis_torow() -> list:
    """Opis torów do ramki `konta` protokołu — bez sekretów.

    Pola: id, etykieta, opis, email, katalog, dostepny (katalog istnieje),
    zalogowany (są poświadczenia)."""
    lista = []
    for t in definicje():
        katalog = t['katalog']
        istnieje = os.path.isdir(katalog)
        adres = _email(katalog) if istnieje else None
        lista.append({
            'id': t['id'],
            'etykieta': t['etykieta'],
            'opis': t['opis'],
            'email': adres,
            'katalog': katalog,
            'dostepny': istnieje,
            'zalogowany': bool(adres) or (istnieje and _ma_poswiadczenie(katalog)),
        })
    return lista


def katalog_tokenu(katalog: str):
    """Ścieżka pliku `oauth-token` tego konta albo None, gdy go nie ma."""
    sciezka = os.path.join(katalog, 'oauth-token')
    return sciezka if os.path.isfile(sciezka) else None


def wg_id(ident: str):
    """Definicja toru o danym id albo None."""
    for t in definicje():
        if t['id'] == ident:
            return t
    return None
