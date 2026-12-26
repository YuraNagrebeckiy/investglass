import test from 'node:test';
import assert from 'node:assert/strict';

test('делегированный обработчик: клик по #repGo запускает сбор и пишет статус', async () => {
  const els = {}; const mk = (id) => (els[id] = { id, textContent: '', style: {}, hidden: false, disabled: false, value: '', focus() {}, select() {}, closest(s) { return s.split(',').map((x) => x.trim().slice(1)).includes(this.id) ? this : null; }, appendChild() {} });
  const handlers = [];
  globalThis.document = {
    body: {}, getElementById: (id) => els[id] || null,
    createElement: () => { const e = { id: '', set innerHTML(v) { ['repGo', 'repSt', 'repTx', 'repCopy'].forEach(mk); } }; return e; },
    addEventListener: (t, f, cap) => handlers.push({ t, f, cap }), execCommand: () => true,
  };
  globalThis.MutationObserver = class { observe() {} };
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} }, userAgent: 'x', onLine: true }, configurable: true, writable: true });
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null };
  mk('cfgData'); els.cfgData.appendChild = () => {};
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}' });
  await import('../src/report.js');
  const h = handlers.find((x) => x.t === 'click');
  assert.ok(h && h.cap === true, 'обработчик клика в фазе перехвата');
  assert.ok(els.repSt.textContent.includes('обработчик подключён'));
  h.f({ target: els.repGo });
  assert.ok(els.repSt.textContent.includes('Кнопка нажата'));
  await new Promise((r) => setTimeout(r, 1500));
  assert.ok(els.repTx.value.includes('ОТЧЁТ INVESTGLASS'));
});
