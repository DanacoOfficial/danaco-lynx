# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Trwały dziennik biegów Danaco AI — jedna linia JSON na zdarzenie.

Plik na dobę: `dziennik/biegi-RRRR-MM-DD.jsonl`. Zapisujemy metadane biegu
(tor, identyfikator, czas, długości) — NIGDY treści poleceń, odpowiedzi ani
tokenów. Dzięki temu dziennik nadaje się do audytu zużycia kont bez ryzyka
wycieku treści spraw.
"""
from __future__ import annotations

import json
import os
import threading
import time
from datetime import datetime, timezone


class Dziennik:
    def __init__(self, katalog: str) -> None:
        self.katalog = katalog
        self._blokada = threading.Lock()
        os.makedirs(katalog, exist_ok=True)

    def _sciezka(self) -> str:
        dzien = datetime.now(timezone.utc).strftime('%Y-%m-%d')
        return os.path.join(self.katalog, f'biegi-{dzien}.jsonl')

    def zapisz(self, wpis: dict) -> None:
        """Dopisuje jedną linię. Błąd zapisu nie może przerwać biegu."""
        rekord = dict(wpis)
        rekord['czas'] = datetime.now(timezone.utc).isoformat()
        rekord['stempel'] = time.time()
        try:
            with self._blokada:
                with open(self._sciezka(), 'a', encoding='utf-8') as fh:
                    fh.write(json.dumps(rekord, ensure_ascii=False) + '\n')
        except OSError as blad:
            print(f'[dziennik] zapis nieudany: {blad}', flush=True)
