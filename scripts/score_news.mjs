// Серверная оценка тона заголовков ленты бесплатными моделями OpenRouter. Ключ берётся только из переменной OPENROUTER_API_KEY (секрет GitHub Actions).
// Результат: data/news-cache.json в формате браузерного кэша na_cache: { cache: { <hid>: { s, rel, w, at } }, updated }.
import fs from 'node:fs';
import { DEFAULTS, isFree, chunk, hid, buildMessages, parseReply } from '../src/engine/newsscore.js';

const OUT = 'data/news-cache.json';
const KEY = process.env.OPENROUTER_API_KEY || '';
const MAX_REQ = Number(process.env.NEWS_MAX_REQ || 12), BATCH = 10, KEEP_MS = 7 * 24 * 3600e3, WINDOW_MS = 72 * 3600e3;
if (!KEY) { console.log('OPENROUTER_API_KEY не задан: оценка пропущена.'); process.exit(0); }

const now = Date.now();
const sheets = JSON.parse(fs.readFileSync('config/sheets.json', 'utf8'));
let feed = [];
try {
  const r = await fetch(`${sheets.url}?a=pub&k=news`, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
  const j = await r.json();
  if (!j || !j.ok) throw new Error((j && j.err) || 'лента не ответила');
  feed = j.items || [];
} catch (e) { console.log('Лента недоступна: ' + e.message); process.exit(0); }

let store = { cache: {}, updated: 0 };
try { store = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* первого файла ещё нет */ }
store.cache = store.cache || {};

const fresh = feed.filter((x) => x && x.t && x.d && x.d * 1000 >= now - WINDOW_MS && !store.cache[hid(x)]).sort((a, b) => b.d - a.d);
console.log(`Лента: ${feed.length}, свежих без оценки: ${fresh.length}`);

async function models() {
  const list = DEFAULTS.models.filter(isFree);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    const free = (j.data || []).map((m) => m.id).filter((id) => /:free$/.test(id) && !/vision|image|embed|audio/i.test(id));
    for (const id of free.slice(0, 8)) if (!list.includes(id)) list.push(id);
  } catch (e) { console.log('Список моделей недоступен: ' + e.message); }
  return list;
}

async function ask(model, messages) {
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://github.com/YuraNagrebeckiy/investglass', 'X-Title': 'InvestGlass' },
    body: JSON.stringify({ model, messages, temperature: 0, max_tokens: 4000 }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error((j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status);
  const c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  const text = Array.isArray(c) ? c.map((x) => x.text || '').join('') : String(c || '');
  if (!text.trim()) throw new Error('пустой ответ');
  return text;
}

if (fresh.length) {
  const chain = await models();
  console.log('Модели: ' + chain.join(' -> '));
  let req = 0, okBatches = 0, good = null;
  const batches = chunk(fresh.slice(0, MAX_REQ * BATCH), BATCH).map((h, n) => [{ k: 'm' + n, name: 'Рынок в целом (без привязки к одному активу)', market: 'all', h }]);
  for (const batch of batches) {
    if (req >= MAX_REQ) break;
    for (const model of good ? [good, ...chain.filter((m) => m !== good)] : chain) {
      if (req >= MAX_REQ) break;
      req++;
      try {
        const parsed = parseReply(await ask(model, buildMessages(batch, now)), batch);
        if (!parsed) throw new Error('ответ не в формате JSON');
        for (const [k, rows] of parsed) { const a = batch.find((x) => x.k === k); for (const r of rows) store.cache[hid(a.h[r.i])] = { s: r.s, rel: r.rel, w: r.w, at: now }; }
        good = model; okBatches++; break;
      } catch (e) { console.log(`${model}: ${e.message}`); }
    }
  }
  console.log(`Запросов: ${req}, успешных пачек: ${okBatches} из ${batches.length}`);
}

for (const k of Object.keys(store.cache)) if (!store.cache[k].at || store.cache[k].at < now - KEEP_MS) delete store.cache[k];
const keys = Object.keys(store.cache);
if (keys.length > 2500) keys.sort((a, b) => store.cache[a].at - store.cache[b].at).slice(0, keys.length - 2500).forEach((k) => delete store.cache[k]);
store.updated = now;
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(store));
console.log('Записано оценок: ' + Object.keys(store.cache).length);
