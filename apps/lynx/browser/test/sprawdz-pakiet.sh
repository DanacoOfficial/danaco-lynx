#!/bin/bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Sprawdzenie ZBUDOWANEGO pakietu Danaco Lynx jednym poleceniem.
# Uzycie:  app/test/sprawdz-pakiet.sh <AppImage> [deb] [port]
# Uruchamia pakiet pod Xvfb z wlasnym HOME, czeka na port debugowania, po czym
# przepuszcza przez niego przeglad narzedzi, przeglad stron i audyt konsoli.
# Na koncu zamyka przegladarke poleceniem CDP (nie sygnalem) i sprzata katalog.
set -u

APPIMAGE="${1:-}"
DEB="${2:-}"
PORT="${3:-9777}"
KATALOG="$(cd "$(dirname "$0")/../.." && pwd)"

if [ -z "$APPIMAGE" ] || [ ! -f "$APPIMAGE" ]; then
  echo "Podaj sciezke do pliku AppImage." >&2
  exit 2
fi

HOME_PROBY="$(mktemp -d /var/tmp/lynx-proba-XXXXXX)"
LOG="$HOME_PROBY/pakiet.log"
BLEDY=0

echo "== Pakiet: $APPIMAGE"
echo "== Port debugowania: $PORT"

HOME="$HOME_PROBY" TMPDIR=/var/tmp xvfb-run -a --server-args="-screen 0 1600x1000x24" \
  "$APPIMAGE" --appimage-extract-and-run --no-sandbox \
  --remote-debugging-port="$PORT" > "$LOG" 2>&1 &

for _ in $(seq 1 40); do
  if curl -s --max-time 2 "http://127.0.0.1:$PORT/json/version" > /dev/null; then break; fi
  sleep 2
done

if ! curl -s --max-time 2 "http://127.0.0.1:$PORT/json/version" > /dev/null; then
  echo "BLAD: pakiet nie podniosl portu debugowania; log: $LOG" >&2
  exit 1
fi

if [ -n "$DEB" ] && [ -f "$DEB" ]; then
  ILE="$(ar p "$DEB" data.tar.xz | tar -tJ 2>/dev/null | grep -c 'resources/tls')"
  if [ "$ILE" = "0" ]; then
    echo "  OK   deb nie niesie materialu TLS"
  else
    echo "  BLAD deb zawiera resources/tls ($ILE pozycji)"
    BLEDY=$((BLEDY + 1))
  fi
fi

for SKRYPT in przeglad-narzedzi.py audyt-dostepnosci-powloki.py audyt-szerokosci-powloki.py audyt-fokusu-powloki.py uchwyt-podzialu.py kafle-pulpitu.py \
             poczta-pulpitu.py spis-nawigacji.py siec-menu.py menu-zakladek.py \
             zgloszenie-pobrania.py kalendarz-pulpitu.py odsylacz-strony.py \
             pasek-zakladek.py szukanie-ustawien.py kosz-na-starcie.py \
             podpowiedzi-omniboksu.py zwijanie-grup.py rozmowa-do-notatki.py otwarcie-pliku.py czytnik-pdf.py pasek-kart.py zakres-historii.py czytnik-wyglad.py spis-powiekszen.py menedzer-zadan.py paleta-przestrzeni.py spis-kart-odsylacze.py kafel-notatnika.py \
             przeglad-stron.py audyt-pustych-stron.py audyt-szerokosci-stron.py audyt-fokusu-stron.py audyt-konsoli-stron.py; do
  echo "== $SKRYPT"
  # UWAGA: status potoku to status OSTATNIEGO polecenia, wiec `| tail`
  # zjadalo kod wyjscia przegladu - sprawdzenie melduje wtedy "bez usterek"
  # mimo przegladu z bledami. Liczy sie status samego skryptu.
  LYNX_PORT="$PORT" python3 -u "$KATALOG/app/test/$SKRYPT" | tail -3
  if [ "${PIPESTATUS[0]}" -ne 0 ]; then
    BLEDY=$((BLEDY + 1))
  fi
done

python3 - "$PORT" <<'PY'
import sys, json, socket, urllib.request
sys.path.insert(0, '/srv/projects/danaco-lynx/environments/production/current/services/lynx/ai')
import ws_protokol
port = sys.argv[1]
url = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version'))['webSocketDebuggerUrl']
s = socket.create_connection(('127.0.0.1', int(port)), timeout=10)
st = ws_protokol.uzgodnij_klient(s, '127.0.0.1:' + port, url.split(port, 1)[1])
p = ws_protokol.PolaczenieWS(s, st, maskuj=True)
p.wyslij_json({'id': 1, 'method': 'Browser.close'})
print('== przegladarka zamknieta')
PY

rm -rf "$HOME_PROBY"
if [ "$BLEDY" = "0" ]; then
  echo "== PAKIET SPRAWDZONY BEZ USTEREK"
else
  echo "== USTERKI: $BLEDY" >&2
fi
exit "$BLEDY"
