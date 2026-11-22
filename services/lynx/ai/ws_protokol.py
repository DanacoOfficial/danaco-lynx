# -*- coding: utf-8 -*-
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Minimalny kodek WebSocket (RFC 6455) — WYŁĄCZNIE biblioteka standardowa.

Powód: rdzeń e-Administratora zachowuje konwencję Huba (serwer_hub.py) —
zero zależności zewnętrznych (brak pakietu `websockets`). Ten moduł dostarcza
obie strony protokołu:

  • uzgodnij_serwer(sock)  — odpowiedź na żądanie HTTP Upgrade od klienta,
  • uzgodnij_klient(sock)  — wysłanie żądania Upgrade (klient testowy CLI),
  • Ramki tekstowe/binarne oraz sterujące (ping/pong/close),
  • maskowanie zgodne z RFC: KLIENT maskuje ładunek, SERWER nie.

Świadome uproszczenia PoC: wysyłamy ramki NIEfragmentowane; przy odbiorze
sklejamy ewentualne fragmenty; ramki sterujące zwracane są bezpośrednio do
warstwy wyżej (PolaczenieWS) i tam obsługiwane (ping→pong, close→koniec).
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import struct
import threading

# Magiczny GUID z RFC 6455 (dołączany do Sec-WebSocket-Key przy uzgodnieniu).
MAGIA = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

OP_KONTYNUACJA = 0x0
OP_TEKST = 0x1
OP_BINARNE = 0x2
OP_ZAMKNIJ = 0x8
OP_PING = 0x9
OP_PONG = 0xA

MAKS_LADUNEK = 16 * 1024 * 1024  # zabezpieczenie: pojedyncza ramka ≤ 16 MB


class BladWS(Exception):
    """Błąd uzgodnienia lub kodowania ramki WebSocket."""


# ── odczyt niskopoziomowy ───────────────────────────────────────────────────

def _czytaj_dokladnie(strumien, n: int) -> bytes:
    """Czyta DOKŁADNIE n bajtów albo rzuca BladWS (EOF)."""
    if n <= 0:
        return b''
    bufor = bytearray()
    while len(bufor) < n:
        kawalek = strumien.read(n - len(bufor))
        if not kawalek:
            raise BladWS('Zerwane połączenie (EOF w trakcie odbioru).')
        bufor += kawalek
    return bytes(bufor)


def _czytaj_naglowki_http(strumien) -> str:
    """Czyta blok nagłówków HTTP do pustej linii (\\r\\n\\r\\n)."""
    dane = bytearray()
    while b'\r\n\r\n' not in dane:
        kawalek = strumien.read(1)
        if not kawalek:
            raise BladWS('Zerwane połączenie w trakcie uzgodnienia HTTP.')
        dane += kawalek
        if len(dane) > 65536:
            raise BladWS('Nagłówki HTTP zbyt duże.')
    return dane.decode('latin-1')


def _parsuj_naglowki(surowe: str) -> tuple[str, dict[str, str]]:
    """Rozbija surowy blok HTTP na (linia_startowa, {nagłówek: wartość})."""
    linie = surowe.split('\r\n')
    linia_startowa = linie[0] if linie else ''
    naglowki: dict[str, str] = {}
    for linia in linie[1:]:
        if ':' in linia:
            klucz, wartosc = linia.split(':', 1)
            naglowki[klucz.strip().lower()] = wartosc.strip()
    return linia_startowa, naglowki


# ── uzgodnienie (handshake) ─────────────────────────────────────────────────

def uzgodnij_serwer(sock):
    """Strona SERWERA: przyjmuje żądanie Upgrade, odsyła 101 Switching Protocols.

    Zwraca (strumien_bufor, linia_startowa, naglowki). Strumień bufora
    (sock.makefile('rb')) należy przekazać dalej do odbioru ramek."""
    strumien = sock.makefile('rb')
    surowe = _czytaj_naglowki_http(strumien)
    linia_startowa, naglowki = _parsuj_naglowki(surowe)
    klucz = naglowki.get('sec-websocket-key')
    if naglowki.get('upgrade', '').lower() != 'websocket' or not klucz:
        try:
            sock.sendall(b'HTTP/1.1 400 Bad Request\r\n'
                         b'Content-Length: 0\r\n\r\n')
        except OSError:
            pass
        raise BladWS('To nie jest prawidłowe żądanie WebSocket.')
    akcept = base64.b64encode(
        hashlib.sha1((klucz + MAGIA).encode('ascii')).digest()).decode('ascii')
    odpowiedz = ('HTTP/1.1 101 Switching Protocols\r\n'
                 'Upgrade: websocket\r\n'
                 'Connection: Upgrade\r\n'
                 f'Sec-WebSocket-Accept: {akcept}\r\n\r\n')
    sock.sendall(odpowiedz.encode('ascii'))
    return strumien, linia_startowa, naglowki


def uzgodnij_klient(sock, host: str, sciezka: str = '/'):
    """Strona KLIENTA: wysyła żądanie Upgrade, weryfikuje odpowiedź 101.

    Zwraca strumień bufora do odbioru ramek."""
    klucz = base64.b64encode(os.urandom(16)).decode('ascii')
    zadanie = (f'GET {sciezka} HTTP/1.1\r\n'
               f'Host: {host}\r\n'
               'Upgrade: websocket\r\n'
               'Connection: Upgrade\r\n'
               f'Sec-WebSocket-Key: {klucz}\r\n'
               'Sec-WebSocket-Version: 13\r\n\r\n')
    sock.sendall(zadanie.encode('ascii'))
    strumien = sock.makefile('rb')
    surowe = _czytaj_naglowki_http(strumien)
    linia_startowa, _ = _parsuj_naglowki(surowe)
    if '101' not in linia_startowa:
        raise BladWS(f'Serwer odrzucił uzgodnienie: {linia_startowa!r}')
    return strumien


# ── ramki ────────────────────────────────────────────────────────────────────

def wyslij_ramke(sock, dane, opcode: int = OP_TEKST, maskuj: bool = False) -> None:
    """Wysyła pojedynczą (niefragmentowaną) ramkę WebSocket."""
    if isinstance(dane, str):
        dane = dane.encode('utf-8')
    naglowek = bytearray()
    naglowek.append(0x80 | (opcode & 0x0F))  # FIN=1 + opcode
    dlugosc = len(dane)
    bit_maski = 0x80 if maskuj else 0x00
    if dlugosc < 126:
        naglowek.append(bit_maski | dlugosc)
    elif dlugosc < 65536:
        naglowek.append(bit_maski | 126)
        naglowek += struct.pack('>H', dlugosc)
    else:
        naglowek.append(bit_maski | 127)
        naglowek += struct.pack('>Q', dlugosc)
    if maskuj:
        maska = os.urandom(4)
        naglowek += maska
        dane = bytes(bajt ^ maska[i % 4] for i, bajt in enumerate(dane))
    sock.sendall(bytes(naglowek) + dane)


def odbierz_ramke(strumien):
    """Odbiera jedną logiczną wiadomość (sklejając fragmenty).

    Zwraca (opcode, ladunek_bajty). Ramki sterujące (ping/pong/close) zwracane
    są natychmiast (bez sklejania), aby warstwa wyżej mogła zareagować."""
    fragmenty: list[bytes] = []
    opcode_wiadomosci: int | None = None
    while True:
        dwa = _czytaj_dokladnie(strumien, 2)
        bajt0, bajt1 = dwa[0], dwa[1]
        fin = bajt0 & 0x80
        opcode = bajt0 & 0x0F
        zamaskowane = bajt1 & 0x80
        dlugosc = bajt1 & 0x7F
        if dlugosc == 126:
            dlugosc = struct.unpack('>H', _czytaj_dokladnie(strumien, 2))[0]
        elif dlugosc == 127:
            dlugosc = struct.unpack('>Q', _czytaj_dokladnie(strumien, 8))[0]
        if dlugosc > MAKS_LADUNEK:
            raise BladWS(f'Ramka przekracza limit {MAKS_LADUNEK} B.')
        maska = _czytaj_dokladnie(strumien, 4) if zamaskowane else b''
        ladunek = _czytaj_dokladnie(strumien, dlugosc) if dlugosc else b''
        if zamaskowane:
            ladunek = bytes(bajt ^ maska[i % 4]
                            for i, bajt in enumerate(ladunek))
        # Ramki sterujące — natychmiast do warstwy wyżej (mogą przeplatać dane,
        # ale w tym PoC danych nie fragmentujemy, więc jest to bezpieczne).
        if opcode in (OP_PING, OP_PONG, OP_ZAMKNIJ):
            return opcode, ladunek
        if opcode == OP_KONTYNUACJA:
            fragmenty.append(ladunek)
        else:
            opcode_wiadomosci = opcode
            fragmenty.append(ladunek)
        if fin:
            return opcode_wiadomosci if opcode_wiadomosci is not None else opcode, \
                b''.join(fragmenty)


# ── połączenie wysokiego poziomu (JSON + obsługa ramek sterujących) ──────────

class PolaczenieWS:
    """Opakowanie na gniazdo: wysyłka/odbiór wiadomości JSON.

    Automatycznie odpowiada pong na ping i sygnalizuje zamknięcie. Wysyłka jest
    serializowana blokadą — bezpieczna przy rozgłaszaniu z wątku roboczego."""

    def __init__(self, sock, strumien, maskuj: bool):
        self.sock = sock
        self.strumien = strumien
        self.maskuj = maskuj  # klient=True, serwer=False
        self._blokada = threading.Lock()
        self._zamkniete = False

    def wyslij_json(self, obiekt) -> None:
        dane = json.dumps(obiekt, ensure_ascii=False)
        with self._blokada:
            if self._zamkniete:
                raise BladWS('Połączenie zamknięte.')
            wyslij_ramke(self.sock, dane, OP_TEKST, self.maskuj)

    def odbierz_json(self):
        """Zwraca kolejną wiadomość JSON (dict) albo None przy zamknięciu."""
        while True:
            try:
                opcode, ladunek = odbierz_ramke(self.strumien)
            except (BladWS, OSError):
                return None
            if opcode == OP_ZAMKNIJ:
                self._odpowiedz_zamkniecie(ladunek)
                return None
            if opcode == OP_PING:
                with self._blokada:
                    if not self._zamkniete:
                        wyslij_ramke(self.sock, ladunek, OP_PONG, self.maskuj)
                continue
            if opcode == OP_PONG:
                continue
            if opcode == OP_TEKST:
                try:
                    return json.loads(ladunek.decode('utf-8'))
                except (ValueError, UnicodeDecodeError):
                    continue
            # ramki binarne w tym protokole ignorujemy
            continue

    def _odpowiedz_zamkniecie(self, ladunek: bytes) -> None:
        with self._blokada:
            if self._zamkniete:
                return
            self._zamkniete = True
            try:
                wyslij_ramke(self.sock, ladunek[:2], OP_ZAMKNIJ, self.maskuj)
            except OSError:
                pass

    def zamknij(self) -> None:
        with self._blokada:
            if not self._zamkniete:
                self._zamkniete = True
                try:
                    wyslij_ramke(self.sock, b'', OP_ZAMKNIJ, self.maskuj)
                except OSError:
                    pass
        try:
            self.sock.close()
        except OSError:
            pass
