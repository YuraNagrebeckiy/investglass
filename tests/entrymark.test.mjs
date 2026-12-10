import test from 'node:test';
import assert from 'node:assert/strict';

test('обёртка графика работает с библиотекой, у которой свойства неизменяемы', async () => {
  globalThis.window = {}; globalThis.setInterval = () => 0; globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
  await import('../src/entrymark.js');
  const series = { setData() { return 'ok'; }, update() {} };
  const lib = Object.freeze({ createChart: Object.freeze(function () { return { addCandlestickSeries() { return series; } }; }), version: () => '4.2.0' });
  window.LightweightCharts = lib;
  const got = window.LightweightCharts;
  assert.equal(typeof got.createChart, 'function');
  assert.equal(got.version(), '4.2.0');
  const chart = got.createChart({ id: 'shChart' }), s = chart.addCandlestickSeries();
  assert.equal(s.setData([{ time: 1 }]), 'ok');
  assert.notEqual(got.createChart, lib.createChart);
});
