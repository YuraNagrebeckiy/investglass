// Удалённые уведомления не должны возвращаться после обновления страницы.
// Причины возврата: фоновая проверка каждые 30 секунд записывает старый снимок списка поверх удаления, а облачная синхронизация при слиянии добавляет обратно записи, которые есть в таблице.
// Решение: id удалённого уведомления запоминается в ig_alerts_del, и при любой записи ig_alerts такие записи отбрасываются.
const KEY = 'ig_alerts', DEL = 'ig_alerts_del';

export function withoutDeleted(raw, del) {
  try {
    const a = JSON.parse(raw);
    if (!Array.isArray(a) || !del.length) return raw;
    const s = new Set(del), f = a.filter((x) => !(x && s.has(x.id)));
    return f.length === a.length ? raw : JSON.stringify(f);
  } catch { return raw; }
}

if (typeof Storage !== 'undefined' && typeof localStorage !== 'undefined') {
  const readDel = () => { try { const d = JSON.parse(localStorage.getItem(DEL)); return Array.isArray(d) ? d : []; } catch { return []; } };
  const SP = Storage.prototype, prev = SP.setItem;
  SP.setItem = function (k, v) { return prev.call(this, k, k === KEY ? withoutDeleted(v, readDel()) : v); };
  const cur = localStorage.getItem(KEY);
  if (cur) { const f = withoutDeleted(cur, readDel()); if (f !== cur) localStorage.setItem(KEY, f); }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('#alCard [data-del]') : null;
      if (!b) return;
      const id = +b.dataset.del;
      if (!id) return;
      const d = readDel();
      if (!d.includes(id)) localStorage.setItem(DEL, JSON.stringify([...d, id].slice(-300)));
    }, true);
  }
}
