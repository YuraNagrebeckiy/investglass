// Справочные описания активов. Временная краткая версия, полные описания подключатся следующим коммитом.
const OTHER = { s: 'Актив', t: 'Описание добавляется.', d: ['Результаты и прогнозы бумаги.', 'Ключевая ставка и общий настрой рынка.', 'Курс рубля.'], n: ['Отчётность, решения о дивидендах, санкции.'], w: [['SBER', 'индикатор рынка'], ['IMOEX', 'индекс Мосбиржи']], r: 'Это общая справка, не инвестиционная рекомендация.' };

export function describe(a, ctx) {
  const crypto = ctx.market === 'crypto', sym = crypto ? (a.name || a.id.replace('-USDT', '')).toUpperCase() : a.id;
  return { kind: crypto ? 'crypto' : ctx.kind || 'stock', sector: OTHER.s, tagline: OTHER.t, summary: '', d: OTHER.d, n: OTHER.n, w: OTHER.w, r: OTHER.r, names: { name: crypto ? sym : a.name, full: a.full || '', short: a.short || '', code: crypto ? sym : a.id, pair: a.id, isin: a.isin || '' } };
}
