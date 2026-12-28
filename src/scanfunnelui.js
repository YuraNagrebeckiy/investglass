// Блок «Воронка по монетам» в окне «Общий анализ» (только чтение): судьба каждой монеты по данным последнего просмотра выбранного горизонта.
// Подключается так же, как scanopts.js: следит за окном и дорисовывает блок перед карточкой актива (#ogD). Ничего не пересчитывает и не меняет результаты просмотра.
import { lastRun, HZ } from './engine/scan.js';
import { lastFunnel } from './engine/corescan.js';
import { lastTop } from './data/okx.js';
import { readStyle, volMin, passCrypto, isJunkCrypto } from './engine/scanplan.js';
import { reconcile, checksum, splitUniverse, universeSummary, funnelHtml } from './engine/scanfunnel.js';

function inject() {
  const host = document.getElementById('ogD');
  if (!host) return;
  const hz = lastRun.horizon, f = hz && lastFunnel[hz];
  if (!f) return;
  const style = readStyle(localStorage), res = lastRun.results || [];
  const key = [hz, f.at, f.list.length, res.length, lastTop.at, style].join('|');
  const cur = document.getElementById('ogFun');
  if (cur && cur.dataset.k === key) return;
  if (cur) cur.remove();
  let html;
  try {
    const entries = reconcile(f.list, res), check = checksum(f.keys, f.list);
    const hasCrypto = f.keys.some((k) => k.startsWith('crypto:'));
    const split = hasCrypto && lastTop.list.length ? splitUniverse(lastTop.list, volMin(style, 'crypto'), passCrypto, isJunkCrypto) : null;
    const uni = split ? universeSummary(lastTop, split, f.keys) : null;
    const cut = split ? lastTop.cutIds.map((id) => ({ id, name: id.replace('-USDT', ''), market: 'crypto', fate: 'cut_topn', reason: 'topn', text: '' })) : [];
    html = funnelHtml({ title: HZ[hz] ? HZ[hz].label.toLowerCase() : hz, at: f.at, entries, check, uni, dropped: split ? [...cut, ...split.dropped] : [] });
  } catch { return; }
  host.insertAdjacentHTML('beforebegin', html);
  const el = document.getElementById('ogFun');
  if (el) el.dataset.k = key;
}

if (typeof document !== 'undefined') new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
