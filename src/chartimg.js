// Превращает SVG графика приложения в PNG для Telegram: белый фон, явные размеры, цвет текста вместо currentColor. Работает только в браузере.
export async function svgToPng(svg, scale = 2) {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!m) throw new Error('нет размеров графика');
  const w = Math.round(+m[1]), h = Math.round(+m[2]);
  const src = svg.replace(/currentColor/g, '#222').replace(/^<svg\b[^>]*>/, (tag) => tag.replace(/\s(width|height|style)="[^"]*"/g, '') .replace('<svg', `<svg width="${w}" height="${h}"`)).replace(/<svg\b(?![^>]*xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"');
  const url = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('график не отрисовался')); i.src = url; });
    const cv = document.createElement('canvas');
    cv.width = w * scale; cv.height = h * scale;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height);
    cx.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) throw new Error('не удалось сохранить картинку');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
