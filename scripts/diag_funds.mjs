// Диагностика списка фондов Мосбиржи: что именно отвечает биржа с серверов GitHub. Пишет data/funds-debug.json.
import { writeFile, mkdir } from 'node:fs/promises';

const ISS = 'https://iss.moex.com/iss';
const out = { updated: new Date().toISOString(), steps: [] };

async function probe(name, url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'investglass/0.4' }, signal: AbortSignal.timeout(25000) });
    const txt = await r.text();
    let js = null;
    try { js = JSON.parse(txt); } catch { /* не JSON */ }
    const info = { name, status: r.status, ms: Date.now() - t0, bytes: txt.length };
    if (js && typeof js === 'object') {
      info.keys = Object.keys(js);
      for (const k of info.keys) {
        const b = js[k];
        if (b && Array.isArray(b.data)) info[k] = { rows: b.data.length, columns: (b.columns || []).slice(0, 12), first: b.data.slice(0, 2) };
      }
    } else info.head = txt.slice(0, 200);
    out.steps.push(info);
    return js;
  } catch (e) {
    out.steps.push({ name, ms: Date.now() - t0, error: e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '') });
    return null;
  }
}

const q = 'iss.meta=off&iss.only=securities,marketdata';
const tqtf = await probe('TQTF securities', `${ISS}/engines/stock/markets/shares/boards/TQTF/securities.json?${q}`);
await probe('TQIF securities', `${ISS}/engines/stock/markets/shares/boards/TQIF/securities.json?${q}`);
await probe('all shares boards', `${ISS}/engines/stock/markets/shares/securities.json?iss.meta=off&iss.only=securities&securities.columns=SECID,BOARDID,SHORTNAME,PREVPRICE&start=0`);

const s = tqtf && tqtf.securities;
if (s && s.data && s.data.length) {
  const id = s.data[0][s.columns.indexOf('SECID')];
  const from = new Date(Date.now() - 420 * 864e5).toISOString().slice(0, 10);
  await probe('candles ' + id, `${ISS}/engines/stock/markets/shares/boards/TQTF/securities/${id}/candles.json?iss.meta=off&interval=24&from=${from}`);
}

await mkdir('data', { recursive: true });
await writeFile('data/funds-debug.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.steps.map((x) => ({ name: x.name, status: x.status, error: x.error })), null, 1));
