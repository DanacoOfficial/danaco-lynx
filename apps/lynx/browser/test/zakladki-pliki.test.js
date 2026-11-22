// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Test wymiany zakladek z innymi przegladarkami (format Netscape).
// Uruchomienie:  node app/test/zakladki-pliki.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-zakladki-'));
const zakladki = require('../zakladki');
const pliki = require('../zakladki-pliki');
zakladki.inicjuj(katalog);

// Fragment eksportu z Chrome, razem z zagniezdzeniem i encjami w tytule.
const zChrome = path.join(katalog, 'z-chrome.html');
fs.writeFileSync(zChrome, `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
    <DT><H3>Prawo</H3>
    <DL><p>
        <DT><A HREF="https://danaco-lex.pl/" ADD_DATE="1700000000">Danaco LEX &amp; orzeczenia</A>
        <DT><A HREF="https://sip.lex.pl/">SIP</A>
    </DL><p>
    <DT><A HREF="https://danaco-group.pl/">Danaco Group</A>
    <DT><A HREF="ftp://stary.serwer/plik">Zasob nieobslugiwany</A>
</DL><p>
`, 'utf8');

const wynik = pliki.importuj(zChrome);
assert.equal(wynik.ok, true, JSON.stringify(wynik));
assert.equal(wynik.dodane, 3, 'trzy adresy http(s)');
assert.equal(wynik.pominiete, 1, 'ftp odrzucone przez zakladki.dodaj');

const lista = zakladki.lista();
const lex = lista.find((z) => z.url.includes('danaco-lex'));
assert.ok(lex, 'zakladka LEX zaimportowana');
assert.equal(lex.tytul, 'Danaco LEX & orzeczenia', 'encje rozwiniete');

// Powtorny import nie tworzy duplikatow.
const drugi = pliki.importuj(zChrome);
assert.equal(drugi.dodane, 0);
assert.equal(zakladki.lista().length, 3);

// Eksport i obieg w druga strone.
const doPliku = path.join(katalog, 'wyjscie.html');
const eksport = pliki.eksportuj(doPliku);
assert.equal(eksport.ok, true);
assert.equal(eksport.zapisane, 3);
const tresc = fs.readFileSync(doPliku, 'utf8');
assert.ok(tresc.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>'), 'naglowek formatu');
assert.ok(tresc.includes('Danaco LEX &amp; orzeczenia'), 'tytul z encja');

const katalogDrugi = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-zakladki2-'));
process.on('exit', () => fs.rmSync(katalogDrugi, { recursive: true, force: true }));
zakladki.inicjuj(katalogDrugi);
assert.equal(zakladki.lista().length, 0);
const powrot = pliki.importuj(doPliku);
assert.equal(powrot.dodane, 3, 'wlasny eksport wraca w calosci');

// Plik, ktory nie jest zakladkami, konczy sie czytelnym bledem.
const smiec = path.join(katalog, 'smiec.txt');
fs.writeFileSync(smiec, 'to zwykly tekst', 'utf8');
const zly = pliki.importuj(smiec);
assert.equal(zly.ok, false);
assert.ok(zly.blad.includes('zakladek'), zly.blad);

fs.rmSync(katalog, { recursive: true, force: true });
console.log('zakladki-pliki.test.js: 6 sprawdzen OK');
