// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Lynx - menedzer zadan. `app.getAppMetrics()` nie mowi, ktory proces
// to ktora karta; dowiazujemy po pid renderera.
'use strict';

const { app } = require('electron');

const RODZAJE = {
  Browser: 'Proces główny',
  Tab: 'Karta',
  Utility: 'Proces pomocniczy',
  GPU: 'Grafika',
  Zygote: 'Zarodek procesów',
  Sandbox: 'Piaskownica',
};

function _opisRodzaju(m) {
  if (m.type === 'Utility' && m.serviceName) return 'Usługa: ' + m.serviceName;
  return RODZAJE[m.type] || m.type || 'Nieznany';
}

/** Lista procesow z nazwami kart tam, gdzie da sie je dowiazac. */
function spis(karty) {
  const wgPid = new Map();
  for (const karta of (karty ? karty.values() : [])) {
    let pid = null;
    try {
      const wc = karta.widok && karta.widok.webContents;
      if (wc && !wc.isDestroyed()) pid = wc.getOSProcessId();
    } catch { pid = null; }
    if (pid) wgPid.set(pid, karta);
  }

  return app.getAppMetrics().map((m) => {
    const karta = wgPid.get(m.pid);
    return {
      pid: m.pid,
      rodzaj: karta ? 'Karta' : _opisRodzaju(m),
      nazwa: karta ? (karta.tytul || karta.url || 'Karta') : _opisRodzaju(m),
      kartaId: karta ? karta.id : null,
      uspiona: karta ? Boolean(karta.uspiona) : false,
      pamiecKb: (m.memory && m.memory.workingSetSize) || 0,
      procesor: m.cpu ? Math.round((m.cpu.percentCPUUsage || 0) * 10) / 10 : 0,
      priorytet: typeof m.integrityLevel === 'string' ? m.integrityLevel : '',
      utworzony: m.creationTime || 0,
    };
  }).sort((a, b) => b.pamiecKb - a.pamiecKb);
}

/** Suma pamieci wszystkich procesow w kilobajtach. */
function sumaPamieci(pozycje) {
  return pozycje.reduce((s, p) => s + p.pamiecKb, 0);
}

module.exports = { spis, sumaPamieci };
