// Блокировка сигналов по устаревшим данным. Работает только когда анализ шёл по сохранённой копии из репозитория:
// живые данные биржи не затрагиваются. Статус копии берётся из data/quality.json (зелёный, жёлтый, красный).
const KIND = { crypto: 'crypto', stock: 'stocks', fund: 'funds' };
const NAME = { crypto: 'криптовалюте', stock: 'акциям', fund: 'фондам' };

// results: результаты сканера; quality: содержимое data/quality.json или null; flags: { cryptoCopy, moexCopy } показывают, использовалась ли копия.
export function gateResults(results, quality, flags = {}) {
  const used = { crypto: !!flags.cryptoCopy, stock: !!flags.moexCopy, fund: !!flags.moexCopy };
  const notes = [], seen = new Set(), keep = [];
  for (const r of results || []) {
    const kind = KIND[r.market];
    if (!kind || !used[r.market]) { keep.push(r); continue; }
    const q = quality && quality.sources && quality.sources[kind];
    const st = q ? q.status : null;
    if (st === 'red') {
      if (!seen.has('red' + r.market)) { seen.add('red' + r.market); notes.push(`Данные по ${NAME[r.market]} взяты из сохранённой копии, она слишком старая${q.ageHours != null ? ' (' + Math.round(q.ageHours) + ' ч)' : ''}: сигналы по этим активам скрыты.`); }
      continue;
    }
    if (st === 'yellow' && !seen.has('yellow' + r.market)) { seen.add('yellow' + r.market); notes.push(`Данные по ${NAME[r.market]} взяты из сохранённой копии и устарели${q.ageHours != null ? ' (' + Math.round(q.ageHours) + ' ч)' : ''}: анализ предварительный.`); }
    if (!q && !seen.has('none' + r.market)) { seen.add('none' + r.market); notes.push(`Данные по ${NAME[r.market]} взяты из сохранённой копии, её возраст неизвестен.`); }
    keep.push(r);
  }
  return { results: keep, notes };
}
