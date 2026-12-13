
const $p = document.getElementById('progress');
async function jpeg(file, maxSide, quality) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  return await new Promise((ok, err) => c.toBlob(b => b ? ok(b) : err(new Error('toBlob')), 'image/jpeg', quality));
}
async function call(method, url, body, type) {
  const r = await fetch(url, { method, body, headers: type ? { 'content-type': type } : {} });
  if (!r.ok) throw new Error(await r.text() || ('Lỗi ' + r.status));
  return r;
}
document.getElementById('files').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  const types = ['image/jpeg','image/png','image/webp','image/gif','image/bmp','image/heic','image/heif','image/avif'];
  let done = 0, failed = 0; const errors = [];
  for (const f of files) {
    $p.textContent = 'Đang tải ' + (done + failed + 1) + '/' + files.length + ': ' + f.name;
    if (!types.includes(f.type)) { failed++; errors.push(f.name + ': không phải ảnh được hỗ trợ'); continue; }
    if (f.size > 50 * 1024 * 1024) { failed++; errors.push(f.name + ': lớn hơn 50 MB'); continue; }
    try {
      const meta = { name: f.name, type: f.type || 'application/octet-stream', size: f.size };
      const { id } = await (await call('POST', '/photos/new', JSON.stringify(meta), 'application/json')).json();
      await call('PUT', '/photos/' + id + '/original', f, meta.type);
      try {
        await call('PUT', '/photos/' + id + '/display', await jpeg(f, 1600, 0.86), 'image/jpeg');
        await call('PUT', '/photos/' + id + '/thumb', await jpeg(f, 480, 0.8), 'image/jpeg');
      } catch (e) { console.warn('Không tạo được bản thu nhỏ, màn hình sẽ dùng ảnh gốc', e); }
      await call('POST', '/photos/' + id + '/done');
      done++;
    } catch (e) { failed++; errors.push(f.name + ': ' + e.message); }
  }
  $p.textContent = 'Xong: ' + done + ' ảnh' + (failed ? ', lỗi ' + failed + ' ảnh:\n' + errors.join('\n') : '.');
  if (!failed) setTimeout(() => location.reload(), 600);
});
