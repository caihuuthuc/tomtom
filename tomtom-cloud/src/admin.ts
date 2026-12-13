// Trang quản trị: thêm/sửa/xoá sự kiện, tải lên/bật/tắt/xoá ảnh.
// Trang HTML do Worker trả về, chạy tốt trên điện thoại. Chỉ phần tải ảnh cần JavaScript
// (trình duyệt tự tạo bản thu nhỏ để màn hình lịch tải nhẹ hơn).

import { AdminUser, Env } from "./auth";
import { allEvents, allPhotos, EventRow, getEvent, getPhoto, photoKey, PhotoRow } from "./db";
import { findLunar, lunarToSolar, nextOccurrence, solarToLunar } from "./lunar";
import { EventInput, isoDate, LIMITS, parseEvent, parsePhotoMeta, PI_READABLE_TYPES, sniffImage, strictInt, typeMatches } from "./validate";


const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
    },
  });

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to } });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

function todayVN(): string {
  // Ngày hôm nay theo giờ Việt Nam (UTC+7)
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function daysFromToday(iso: string): number {
  const a = Date.parse(todayVN() + "T00:00:00Z");
  const b = Date.parse(iso + "T00:00:00Z");
  return Math.round((b - a) / 86400_000);
}

// ---------------------------------------------------------------- giao diện

const STYLE = `
:root{--bg:#F2EFE9;--surface:#FAF8F5;--card:#fff;--subtle:#F4F1EA;--border:rgba(46,90,76,.14);
--text:#1B2420;--text2:#53615B;--muted:#828E89;--accent:#2E5A4C;--soft:rgba(46,90,76,.1);--danger:#A8382B}
*{box-sizing:border-box}
/* Luôn chừa chỗ thanh cuộn: trang dài và trang ngắn không bị lệch nhau khi chuyển tab */
html{scrollbar-gutter:stable}
body{margin:0;background:var(--bg);color:var(--text);
font:16px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:880px;margin:0 auto;padding:16px}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:8px 4px 16px}
h1{font-size:22px;margin:0}h2{font-size:18px;margin:0 0 12px}.who{color:var(--muted);font-size:13px}
section{background:var(--card);border:1px solid var(--border);border-radius:20px;padding:18px;margin-bottom:16px}
form.row{display:grid;grid-template-columns:1fr 160px;gap:10px}
input[type=text],input[type=date]{width:100%;padding:11px 12px;border:1px solid var(--border);border-radius:12px;
font:inherit;background:var(--surface);color:var(--text)}
label.chk{display:inline-flex;gap:6px;align-items:center;color:var(--text2);font-size:14px;margin-right:14px}
.btn{display:inline-block;border:0;border-radius:12px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer;
background:var(--accent);color:#fff;text-decoration:none}
.btn.ghost{background:var(--soft);color:var(--accent)}.btn.danger{background:transparent;color:var(--danger);padding:8px 10px}
.btn.small{padding:7px 12px;font-size:14px}
.actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px}
ul.events{list-style:none;margin:12px 0 0;padding:0}
ul.events li{display:flex;align-items:center;gap:12px;padding:10px 4px;border-top:1px solid var(--border)}
ul.events li.past{opacity:.5}
.badge{min-width:86px;font-weight:700;color:var(--accent);font-size:14px}
.ev{flex:1;min-width:0}.ev b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ev span{color:var(--muted);font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:12px}
.ph{border:1px solid var(--border);border-radius:14px;overflow:hidden;background:var(--subtle)}
.ph img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;background:#e8e3d8}
.ph.off img{opacity:.35}.ph .meta{padding:8px;font-size:12px;color:var(--text2)}
.ph form{display:inline}.ph .acts{display:flex;justify-content:space-between;padding:0 6px 6px}
#progress{color:var(--text2);font-size:14px;margin-top:8px;white-space:pre-line}
.empty{color:var(--muted);padding:8px 4px}
.cal{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-top:12px}
.pick{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}.pick input[type=date]{width:auto}
.conv{margin:8px 2px 0;color:var(--accent);font-size:14px;font-weight:600;min-height:20px}
select,input[type=number]{padding:10px;border:1px solid var(--border);border-radius:12px;font:inherit;background:var(--surface);color:var(--text)}
input[type=number]{width:96px}
.tabs{display:flex;gap:8px;margin:0 0 16px}
.tabs a{padding:9px 18px;border-radius:999px;text-decoration:none;font-weight:600;color:var(--accent);background:var(--soft)}
.tabs a.cur{background:var(--accent);color:#fff}
.err{background:#FBEAE8;color:var(--danger);border-radius:12px;padding:10px 14px;margin-bottom:16px}
@media(max-width:560px){form.row{grid-template-columns:1fr}}
`;

type Tab = "events" | "photos";

function page(title: string, user: AdminUser, body: string, script = "", tab: Tab = "events"): Response {
  const link = (t: Tab, href: string, label: string) => `<a href="${href}"${t === tab ? ' class="cur" aria-current="page"' : ""}>${label}</a>`;
  return html(`<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${STYLE}</style></head><body><main>
<header><h1>Lịch thông minh</h1><span class="who">${esc(user.email)}</span></header>
<nav class="tabs">${link("events", "/", "Sự kiện")}${link("photos", "/photos", "Ảnh trình chiếu")}</nav>
${body}</main>${script ? `<script>${script}</script>` : ""}</body></html>`);
}


const CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"];
const CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];
const canChi = (y: number) => `${CAN[(y + 6) % 10]} ${CHI[(y + 8) % 12]}`;
const monthName = (m: number) => (m === 1 ? "Giêng" : m === 12 ? "Chạp" : String(m));
const lunarDayText = (d: number) => (d <= 10 ? `mùng ${d}` : String(d));

/** Năm âm lịch hiện tại: sự kiện âm lịch một lần chỉ được đặt trong năm này. */
const currentLunarYear = () => solarToLunar(todayVN()).year;

/**
 * Form thêm/sửa sự kiện. Chọn Dương lịch hoặc Âm lịch, mỗi loại một ô chọn riêng; bên dưới hiện ngày quy đổi
 * sang lịch kia (lấy từ /convert). Âm lịch không cho chọn năm: luôn là năm âm hiện tại
 * (sự kiện cũ đã có năm thì giữ năm đó).
 */
function eventForm(action: string, e?: EventRow, submit = "Thêm") {
  const lunar = !!e?.lunar_day;
  const date = e?.date ?? todayVN();
  const nowLunar = solarToLunar(todayVN());
  const lday = e?.lunar_day ?? nowLunar.day, lmonth = e?.lunar_month ?? nowLunar.month;
  const lyear = e?.lunar_year ?? nowLunar.year;
  const opts = (n: number, sel: number, label: (i: number) => string) =>
    Array.from({ length: n }, (_, i) => `<option value="${i + 1}"${i + 1 === sel ? " selected" : ""}>${label(i + 1)}</option>`).join("");
  return `<form method="post" action="${action}" class="evform" autocomplete="off" data-lyear="${lyear}">
  <input type="text" name="description" required maxlength="200" placeholder="Tên sự kiện, ví dụ: Giỗ ông nội" value="${esc(e?.description ?? "")}">
  <div class="cal">
    <label class="chk"><input type="radio" name="cal" value="solar"${lunar ? "" : " checked"}> Dương lịch</label>
    <label class="chk"><input type="radio" name="cal" value="lunar"${lunar ? " checked" : ""}> Âm lịch</label>
  </div>
  <div class="pick solar-in"${lunar ? ' style="display:none"' : ""}>
    <input type="date" name="date" min="1900-01-01" max="2100-12-31" value="${esc(date)}">
  </div>
  <div class="pick lunar-in"${lunar ? "" : ' style="display:none"'}>
    Ngày <select name="lday">${opts(30, lday, lunarDayText)}</select>
    tháng <select name="lmonth">${opts(12, lmonth, monthName)}</select>
    <span class="lyear">năm ${canChi(lyear)} (${lyear})</span>
  </div>
  <p class="conv" aria-live="polite"></p>
  <div class="actions">
    <label class="chk"><input type="checkbox" name="is_recurring"${e?.is_recurring ? " checked" : ""}> Lặp lại hằng năm</label>
    <button class="btn" type="submit">${submit}</button>
  </div>
</form>`;
}

// Hiện ô chọn của loại lịch đang chọn và ngày quy đổi sang lịch kia.
// Đổi loại lịch thì ô mới được điền sẵn ngày tương ứng với ngày vừa chọn.
const FORM_SCRIPT = `
for (const f of document.querySelectorAll('form.evform')) {
  const q = (s) => f.querySelector(s);
  const conv = q('.conv');
  let last = null, seq = 0;
  const isLunar = () => q('input[name=cal]:checked').value === 'lunar';
  async function update() {
    const lunar = isLunar(), rec = q('input[name=is_recurring]').checked;
    q('.solar-in').style.display = lunar ? 'none' : '';
    q('.lunar-in').style.display = lunar ? '' : 'none';
    q('.lyear').style.display = rec ? 'none' : '';
    const params = lunar
      ? { lday: q('[name=lday]').value, lmonth: q('[name=lmonth]').value, lyear: f.dataset.lyear, recurring: rec ? '1' : '' }
      : { date: q('[name=date]').value };
    const my = ++seq;
    try {
      const r = await fetch('/convert?' + new URLSearchParams(params));
      const j = await r.json();
      if (my !== seq) return;
      last = r.ok ? j : null;
      conv.textContent = r.ok ? j.text : (j.error || '');
    } catch (err) { if (my === seq) { last = null; conv.textContent = ''; } }
  }
  for (const radio of f.querySelectorAll('input[name=cal]')) {
    radio.addEventListener('change', () => {
      if (last && isLunar() && last.lunar && !last.lunar.leap) {
        q('[name=lday]').value = last.lunar.day; q('[name=lmonth]').value = last.lunar.month;
      } else if (last && !isLunar() && last.date) {
        q('[name=date]').value = last.date;
      }
      update();
    });
  }
  for (const el of f.querySelectorAll('[name=date],[name=lday],[name=lmonth],[name=is_recurring]')) el.addEventListener('change', update);
  update();
}
`;

/** Mô tả ngày của sự kiện cho danh sách. */
function describeDate(e: EventRow, next: string | null): string {
  const shown = next ? ` · ${formatDate(next)}` : "";
  if (e.lunar_day && e.lunar_month) {
    const lunarText = `Âm ${e.lunar_day}/${e.lunar_month}`;
    return e.is_recurring ? `${lunarText} hằng năm${shown}` : `${lunarText}/${e.lunar_year}${shown}`;
  }
  if (!e.date) return "";
  return e.is_recurring ? `Hằng năm${shown}` : formatDate(e.date);
}

/** Trang Sự kiện: form thêm và danh sách sự kiện sắp tới / đã qua. */
async function eventsPage(env: Env, user: AdminUser, error = ""): Promise<Response> {
  const events = await allEvents(env.DB);
  const today = todayVN();
  const withNext = events.map((e) => ({ e, next: nextOccurrence(e, today) }));
  const upcoming = withNext.filter((x) => x.next).sort((a, b) => a.next!.localeCompare(b.next!) || a.e.id - b.e.id);
  const past = withNext.filter((x) => !x.next).reverse();

  const evItem = ({ e, next }: { e: EventRow; next: string | null }) => {
    const d = next ? daysFromToday(next) : e.date ? daysFromToday(e.date) : -1;
    const badge = d === 0 ? "Hôm nay" : d === 1 ? "Ngày mai" : d > 0 ? `Còn ${d} ngày` : `${-d} ngày trước`;
    return `<li class="${next ? "" : "past"}"><span class="badge">${next ? badge : "Đã qua"}</span>
      <div class="ev"><b>${esc(e.description)}</b><span>${esc(describeDate(e, next))}</span></div>
      <a class="btn ghost small" href="/events/${e.id}">Sửa</a></li>`;
  };

  const body = `${error ? `<div class="err">${esc(error)}</div>` : ""}
<section><h2>Thêm sự kiện</h2>${eventForm("/events")}</section>
<section><h2>Sự kiện sắp tới (${upcoming.length})</h2>
  ${upcoming.length ? `<ul class="events">${upcoming.map(evItem).join("")}</ul>` : `<div class="empty">Chưa có sự kiện sắp tới.</div>`}
  ${past.length ? `<details style="margin-top:12px"><summary class="who">Đã qua (${past.length})</summary><ul class="events">${past.map(evItem).join("")}</ul></details>` : ""}
</section>`;
  return page("Sự kiện · Lịch thông minh", user, body, FORM_SCRIPT, "events");
}

/** Trang Ảnh trình chiếu: tải ảnh lên, bật/tắt, xoá. */
async function photosPage(env: Env, user: AdminUser): Promise<Response> {
  const photos = await allPhotos(env.DB);
  const phItem = (p: PhotoRow) => {
    const ready = p.has_original === 1;
    const thumb = ready ? `<img loading="lazy" src="/photos/${p.id}/thumb" alt="">` : `<img alt="">`;
    const state = !ready ? "Tải lên chưa xong" : p.is_active ? "Đang trình chiếu" : "Đã tắt";
    return `<div class="ph ${p.is_active ? "" : "off"}">${thumb}
      <div class="meta">${esc(state)}<br>${(p.size / 1048576).toFixed(1)} MB</div>
      <div class="acts">
        ${ready ? `<form method="post" action="/photos/${p.id}/toggle"><button class="btn ghost small">${p.is_active ? "Tắt" : "Bật"}</button></form>` : "<span></span>"}
        <form method="post" action="/photos/${p.id}/delete" onsubmit="return confirm('Xoá hẳn ảnh này? Không khôi phục được.')"><button class="btn danger small">Xoá</button></form>
      </div></div>`;
  };

  const body = `<section><h2>Ảnh trình chiếu (${photos.filter((p) => p.is_active).length} đang bật)</h2>
  <label class="btn" for="files">Chọn ảnh để tải lên</label>
  <input id="files" type="file" accept="image/*" multiple hidden>
  <div id="progress"></div>
  ${photos.length ? `<div class="grid">${photos.map(phItem).join("")}</div>` : `<div class="empty">Chưa có ảnh.</div>`}
</section>`;
  return page("Ảnh · Lịch thông minh", user, body, UPLOAD_SCRIPT, "photos");
}

// Tải ảnh: tạo phiên -> PUT ảnh gốc -> PUT bản hiển thị + ảnh nhỏ (nếu trình duyệt giải mã được) -> hoàn tất.
const UPLOAD_SCRIPT = `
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
  $p.textContent = 'Xong: ' + done + ' ảnh' + (failed ? ', lỗi ' + failed + ' ảnh:\\n' + errors.join('\\n') : '.');
  if (!failed) setTimeout(() => location.reload(), 600);
});
`;

async function editEventPage(env: Env, user: AdminUser, id: number): Promise<Response> {
  const e = await getEvent(env.DB, id);
  if (!e) return redirect("/");
  return page("Sửa sự kiện", user, `
<section><h2>Sửa sự kiện</h2>${eventForm(`/events/${id}`, e, "Lưu")}
  <div class="actions"><a class="btn ghost" href="/">Quay lại</a>
  <form method="post" action="/events/${id}/delete" onsubmit="return confirm('Xoá sự kiện này?')"><button class="btn danger">Xoá sự kiện</button></form></div>
</section>`, FORM_SCRIPT);
}

// ---------------------------------------------------------------- xử lý

/** Đọc form sự kiện (giới hạn kích thước) rồi kiểm tra bằng validate.ts. */
async function readEventForm(req: Request, existing?: EventRow): Promise<EventInput | string> {
  if (!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return "Dữ liệu gửi lên không đúng dạng form.";
  const body = await readLimited(req, LIMITS.formBodyMax);
  if (body === null) return "Dữ liệu gửi lên quá lớn.";
  const fields = new URLSearchParams(body);
  // Người dùng không chọn năm âm: dùng năm âm hiện tại, hoặc giữ năm của sự kiện đang sửa. Bỏ qua lyear gửi lên.
  fields.set("lyear", String(existing?.lunar_year ?? currentLunarYear()));
  const r = parseEvent(fields);
  return r.ok ? r.value : r.error;
}

/** Đọc thân request dạng chữ, tối đa `max` byte; quá thì trả null. */
async function readLimited(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > max) return null;
  const buf = await req.arrayBuffer();
  if (buf.byteLength > max) return null;
  return new TextDecoder().decode(buf);
}

/** Đọc vài byte đầu của luồng để nhận dạng file, trả lại luồng nguyên vẹn để lưu. */
async function peekStream(body: ReadableStream<Uint8Array>, n: number): Promise<{ head: Uint8Array; stream: ReadableStream<Uint8Array> }> {
  const [a, b] = body.tee();
  const reader = a.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  while (got < n) {
    const { value, done } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    got += value.byteLength;
  }
  reader.cancel().catch(() => {});
  const head = new Uint8Array(Math.min(got, n));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, head.length - off);
    head.set(part, off);
    off += part.length;
    if (off >= head.length) break;
  }
  return { head, stream: b };
}

const badRequest = (msg: string, status = 400) =>
  new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

async function deletePhoto(env: Env, p: PhotoRow) {
  await env.PHOTOS.delete([photoKey(p, "original"), photoKey(p, "display"), photoKey(p, "thumb")]);
  await env.DB.prepare("DELETE FROM photos WHERE id = ?").bind(p.id).run();
}

/**
 * Quy đổi ngày cho form (GET /convert):
 *   ?date=YYYY-MM-DD                         → ngày âm tương ứng
 *   ?lday=&lmonth=&lyear=[&recurring=1]      → ngày dương (lặp lại: lần tới tính từ hôm nay)
 */
function convertDate(q: URLSearchParams): Response {
  if (q.has("date")) {
    const date = isoDate(q.get("date"));
    if (!date) return json({ error: "Ngày dương lịch không hợp lệ." }, 400);
    const l = solarToLunar(date);
    const text = `Âm lịch: ${lunarDayText(l.day)} tháng ${monthName(l.month)}${l.leap ? " nhuận" : ""} năm ${canChi(l.year)}`;
    return json({ lunar: l, text });
  }
  const day = strictInt(q.get("lday"), 1, 30), month = strictInt(q.get("lmonth"), 1, 12);
  const year = strictInt(q.get("lyear"), LIMITS.lunarYearMin, LIMITS.lunarYearMax);
  if (day === null || month === null || year === null) return json({ error: "Ngày âm lịch không hợp lệ." }, 400);
  if (q.get("recurring") === "1") {
    const next = findLunar(day, month, todayVN());
    return json({ date: next, text: next ? `Lần tới: ${formatDate(next)} dương lịch` : "" });
  }
  const date = lunarToSolar(day, month, year);
  if (!date) return json({ error: "Không tìm được ngày dương ứng với ngày âm này." }, 400);
  const past = date < todayVN() ? " (đã qua)" : "";
  return json({ date, text: `Dương lịch: ${formatDate(date)}${past}` });
}

export async function handleAdmin(req: Request, env: Env, user: AdminUser, path: string): Promise<Response> {
  const method = req.method;

  // Chống gửi form từ trang khác (CSRF): yêu cầu thay đổi dữ liệu phải cùng nguồn.
  if (method !== "GET" && method !== "HEAD") {
    // Trình duyệt luôn gửi Origin với POST/PUT; thiếu hoặc khác nguồn thì từ chối.
    if (req.headers.get("Origin") !== new URL(req.url).origin) return badRequest("Yêu cầu không hợp lệ.", 403);
  }

  if (method === "GET" && path === "/") return eventsPage(env, user);
  if (method === "GET" && path === "/photos") return photosPage(env, user);
  if (method === "GET" && path === "/convert") return convertDate(new URL(req.url).searchParams);

  // --- sự kiện
  if (method === "POST" && path === "/events") {
    const e = await readEventForm(req);
    if (typeof e === "string") return eventsPage(env, user, e);
    await env.DB.prepare(
      "INSERT INTO events (description, date, lunar_day, lunar_month, lunar_year, is_recurring) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(e.description, e.date, e.lunar_day, e.lunar_month, e.lunar_year, e.is_recurring).run();
    return redirect("/");
  }
  let m = path.match(/^\/events\/(\d{1,9})(\/delete)?$/);
  if (m) {
    const id = Number(m[1]);
    const existing = await getEvent(env.DB, id);
    if (!existing) return badRequest("Không tìm thấy sự kiện.", 404);
    if (method === "GET" && !m[2]) return editEventPage(env, user, id);
    if (method === "POST" && m[2]) {
      await env.DB.prepare("DELETE FROM events WHERE id = ?").bind(id).run();
      return redirect("/");
    }
    if (method === "POST") {
      const e = await readEventForm(req, existing);
      if (typeof e === "string") return eventsPage(env, user, e);
      await env.DB.prepare(
        "UPDATE events SET description = ?, date = ?, lunar_day = ?, lunar_month = ?, lunar_year = ?, is_recurring = ?, updated_at = datetime('now') WHERE id = ?",
      ).bind(e.description, e.date, e.lunar_day, e.lunar_month, e.lunar_year, e.is_recurring, id).run();
      return redirect("/");
    }
  }

  // --- ảnh
  if (method === "POST" && path === "/photos/new") {
    if (!req.headers.get("content-type")?.startsWith("application/json")) return badRequest("Cần dữ liệu JSON.");
    const text = await readLimited(req, LIMITS.jsonBodyMax);
    if (text === null) return badRequest("Dữ liệu gửi lên quá lớn.", 413);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return badRequest("Dữ liệu JSON không hợp lệ.");
    }
    const meta = parsePhotoMeta(raw);
    if (!meta.ok) return badRequest(meta.error);
    const prefix = `photos/${crypto.randomUUID()}/`;
    const row = await env.DB.prepare(
      "INSERT INTO photos (r2_prefix, original_name, content_type, size) VALUES (?, ?, ?, ?) RETURNING id",
    ).bind(prefix, meta.value.name, meta.value.type, meta.value.size).first<{ id: number }>();
    return json({ id: row!.id });
  }

  m = path.match(/^\/photos\/(\d{1,9})\/(original|display|thumb|done|toggle|delete)$/);
  if (m) {
    const photo = await getPhoto(env.DB, Number(m[1]));
    if (!photo) return badRequest("Không tìm thấy ảnh.", 404);
    const action = m[2];

    if (method === "PUT" && (action === "original" || action === "display" || action === "thumb")) {
      // Thứ tự tải lên: ảnh gốc một lần, rồi bản hiển thị / ảnh nhỏ một lần, trước khi hoàn tất.
      if (photo.is_active) return badRequest("Ảnh đã tải lên xong, không ghi đè được.", 409);
      if (action === "original" && photo.has_original) return badRequest("Ảnh gốc đã được tải lên.", 409);
      if (action !== "original" && !photo.has_original) return badRequest("Cần tải ảnh gốc trước.", 409);
      if ((action === "display" && photo.has_display) || (action === "thumb" && photo.has_thumb)) {
        return badRequest("Đã tải lên rồi.", 409);
      }

      const len = Number(req.headers.get("content-length") ?? "");
      if (!req.body || !Number.isInteger(len) || len < 1) return badRequest("Thiếu dung lượng file.", 411);
      const max = action === "original" ? LIMITS.originalMax : action === "display" ? LIMITS.displayMax : LIMITS.thumbMax;
      if (len > max) return badRequest(`File lớn hơn ${max / 1048576} MB.`, 413);
      if (action === "original" && len !== photo.size) return badRequest("Dung lượng không khớp với lúc khai báo.");

      // Kiểm tra nội dung thật của file, không tin header trình duyệt gửi
      const { head, stream } = await peekStream(req.body, 16);
      const sniffed = sniffImage(head);
      const expected = action === "original" ? photo.content_type : "image/jpeg";
      if (!typeMatches(expected, sniffed)) {
        stream.cancel().catch(() => {});
        if (action === "original") await deletePhoto(env, photo); // bỏ ảnh tải dở, không để rác trong danh sách
        return badRequest(action === "original" ? "Nội dung file không phải ảnh đúng loại đã khai báo." : "Bản thu nhỏ phải là JPEG.", 415);
      }
      const type = expected;
      // FixedLengthStream bảo đảm R2 nhận đúng `len` byte, không hơn
      const fixed = new FixedLengthStream(len);
      stream.pipeTo(fixed.writable).catch(() => {});
      await env.PHOTOS.put(photoKey(photo, action), fixed.readable, { httpMetadata: { contentType: type } });
      const col = action === "original" ? "has_original" : action === "display" ? "has_display" : "has_thumb";
      const sizeSql = action === "original" ? ", size = ?" : "";
      const stmt = env.DB.prepare(`UPDATE photos SET ${col} = 1${sizeSql}, updated_at = datetime('now') WHERE id = ?`);
      await (action === "original" ? stmt.bind(len, photo.id) : stmt.bind(photo.id)).run();
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && action === "done") {
      if (photo.is_active) return new Response(null, { status: 204 });
      if (!photo.has_original) return badRequest("Chưa tải ảnh gốc.", 409);
      // Pi không đọc được HEIC/AVIF: bắt buộc có bản hiển thị JPEG, không thì huỷ ảnh này
      if (!PI_READABLE_TYPES.includes(photo.content_type) && !photo.has_display) {
        await deletePhoto(env, photo);
        return badRequest("Trình duyệt này không đọc được ảnh HEIC/AVIF nên không tạo được bản hiển thị. Hãy xuất ảnh ra JPEG rồi tải lại.", 422);
      }
      await env.DB.prepare("UPDATE photos SET is_active = 1, updated_at = datetime('now') WHERE id = ?").bind(photo.id).run();
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && action === "toggle") {
      if (!photo.has_original) return badRequest("Ảnh chưa tải lên xong.", 409);
      await env.DB.prepare("UPDATE photos SET is_active = 1 - is_active, updated_at = datetime('now') WHERE id = ? AND has_original = 1")
        .bind(photo.id).run();
      return redirect("/photos");
    }
    if (method === "POST" && action === "delete") {
      await deletePhoto(env, photo);
      return redirect("/photos");
    }
  }

  m = path.match(/^\/photos\/(\d{1,9})\/(thumb|view)$/);
  if (m && method === "GET") {
    const photo = await getPhoto(env.DB, Number(m[1]));
    if (!photo) return new Response("Not found", { status: 404 });
    const order: ("thumb" | "display" | "original")[] =
      m[2] === "thumb" ? ["thumb", "display", "original"] : ["original"];
    for (const kind of order) {
      if ((kind === "thumb" && !photo.has_thumb) || (kind === "display" && !photo.has_display)) continue;
      const obj = await env.PHOTOS.get(photoKey(photo, kind));
      if (obj) {
        return new Response(obj.body, {
          headers: {
            "content-type": kind === "original" ? photo.content_type : "image/jpeg",
            "cache-control": "private, max-age=86400",
          },
        });
      }
    }
    return new Response("Not found", { status: 404 });
  }

  return new Response("Không tìm thấy", { status: 404 });
}
