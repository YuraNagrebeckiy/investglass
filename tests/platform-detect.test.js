import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPlatform, pcUrl, platformLabel, PC_DEFAULT_URL } from '../src/platform.js';

const reply = (body) => async () => ({ json: async () => body });

test('определение платформы: сервер ПК отвечает, значит PC', async () => {
  let url;
  const p = await detectPlatform({ fetchFn: async (u) => { url = u; return { json: async () => ({ ok: true, name: 'investglass-pc' }) }; }, storage: null });
  assert.equal(p, 'PC');
  assert.equal(url, PC_DEFAULT_URL + '/api/health');
});

test('определение платформы: нет сервера, чужой ответ или ошибка дают Web', async () => {
  assert.equal(await detectPlatform({ fetchFn: async () => { throw new Error('refused'); }, storage: null }), 'Web');
  assert.equal(await detectPlatform({ fetchFn: reply({ ok: true, name: 'other' }), storage: null }), 'Web');
  assert.equal(await detectPlatform({ fetchFn: reply({ ok: false, name: 'investglass-pc' }), storage: null }), 'Web');
  assert.equal(await detectPlatform({ fetchFn: async () => ({ json: async () => { throw new Error('not json'); } }), storage: null }), 'Web');
  assert.equal(await detectPlatform({ fetchFn: null, storage: null }), 'Web');
});

test('определение платформы: зависший сервер не держит проверку дольше таймаута', async () => {
  const hang = (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('abort'))));
  const t0 = Date.now();
  assert.equal(await detectPlatform({ fetchFn: hang, storage: null, timeoutMs: 50 }), 'Web');
  assert.ok(Date.now() - t0 < 1000);
});

test('адрес сервера: pc_url из хранилища, лишние слэши убираются', () => {
  assert.equal(pcUrl({ getItem: () => 'http://127.0.0.1:3200//' }), 'http://127.0.0.1:3200');
  assert.equal(pcUrl({ getItem: () => null }), PC_DEFAULT_URL);
  assert.equal(pcUrl({ getItem: () => { throw new Error('denied'); } }), PC_DEFAULT_URL);
});

test('вне браузера метка не задана, тексты сообщений прежние', () => {
  assert.equal(platformLabel(), '');
});
