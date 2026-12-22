// Trang quản trị: thêm/sửa/xoá sự kiện, tải lên/bật/tắt/xoá ảnh.
// Trang HTML do Worker trả về, chạy tốt trên điện thoại. Chỉ phần tải ảnh cần JavaScript
// (trình duyệt tự tạo bản thu nhỏ để màn hình lịch tải nhẹ hơn).

import { AdminUser, Env } from "./auth";
import { allEvents, EventRow, getEvent } from "./db";
import { findLunar, lunarToSolar, nextOccurrence, solarToLunar } from "./lunar";
import {
  createPhoto, deletePhoto, finishUpload, listPhotos, Photo, PHOTO_MAX, PHOTO_TYPES, PhotoError, PhotoKind,
  readOriginal, readThumb, storeFile, togglePhoto,
} from "./photos";
import { EventInput, isoDate, LIMITS, parseEvent, strictInt } from "./validate";
// CSS và script của trang, nhúng vào HTML dưới dạng chữ (xem [[rules]] trong wrangler.toml).
import STYLE from "./assets/admin.css";
// Hiện ô chọn của loại lịch đang chọn và ngày quy đổi sang lịch kia.
// Đổi loại lịch thì ô mới được điền sẵn ngày tương ứng với ngày vừa chọn.
import FORM_SCRIPT from "./assets/event-form.js";
// Tải ảnh: tạo phiên -> PUT ảnh gốc -> PUT bản hiển thị + ảnh nhỏ -> hoàn tất.
import UPLOAD_SCRIPT from "./assets/photo-upload.js";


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
  const photos = await listPhotos(env);
  const phItem = (p: Photo) => {
    const ready = p.state !== "incomplete";
    const thumb = ready ? `<img loading="lazy" src="/photos/${p.id}/thumb" alt="">` : `<img alt="">`;
    const state = { incomplete: "Tải lên chưa xong", on: "Đang trình chiếu", off: "Đã tắt" }[p.state];
    return `<div class="ph ${p.state === "on" ? "" : "off"}">${thumb}
      <div class="meta">${esc(state)}<br>${(p.size / 1048576).toFixed(1)} MB</div>
      <div class="acts">
        ${ready ? `<form method="post" action="/photos/${p.id}/toggle"><button class="btn ghost small">${p.state === "on" ? "Tắt" : "Bật"}</button></form>` : "<span></span>"}
        <form method="post" action="/photos/${p.id}/delete" onsubmit="return confirm('Xoá hẳn ảnh này? Không khôi phục được.')"><button class="btn danger small">Xoá</button></form>
      </div></div>`;
  };

  const body = `<section><h2>Ảnh trình chiếu (${photos.filter((p) => p.state === "on").length} đang bật)</h2>
  <label class="btn" for="files">Chọn ảnh để tải lên</label>
  <input id="files" type="file" accept="image/*" multiple hidden data-types="${PHOTO_TYPES.join(" ")}" data-max="${PHOTO_MAX.original}">
  <div id="progress"></div>
  ${photos.length ? `<div class="grid">${photos.map(phItem).join("")}</div>` : `<div class="empty">Chưa có ảnh.</div>`}
</section>`;
  return page("Ảnh · Lịch thông minh", user, body, UPLOAD_SCRIPT, "photos");
}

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

const badRequest = (msg: string, status = 400) =>
  new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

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
  const m = path.match(/^\/events\/(\d{1,9})(\/delete)?$/);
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

  try {
    return await handlePhotos(req, env, path);
  } catch (e) {
    if (e instanceof PhotoError) return badRequest(e.message, e.status);
    throw e;
  }
}

async function handlePhotos(req: Request, env: Env, path: string): Promise<Response> {
  const method = req.method;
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
    return json({ id: await createPhoto(env, raw) });
  }

  const m = path.match(/^\/photos\/(\d{1,9})\/(original|display|thumb|done|toggle|delete|view)$/);
  if (m) {
    const id = Number(m[1]);
    switch (`${method} ${m[2]}`) {
      case "PUT original":
      case "PUT display":
      case "PUT thumb":
        await storeFile(env, id, m[2] as PhotoKind, req.body, Number(req.headers.get("content-length") ?? ""));
        return new Response(null, { status: 204 });
      case "POST done":
        await finishUpload(env, id);
        return new Response(null, { status: 204 });
      case "POST toggle":
        await togglePhoto(env, id);
        return redirect("/photos");
      case "POST delete":
        await deletePhoto(env, id);
        return redirect("/photos");
      case "GET thumb":
      case "GET view": {
        const { type, object } = await (m[2] === "thumb" ? readThumb(env, id) : readOriginal(env, id));
        return new Response(object.body, {
          headers: { "content-type": type, "cache-control": "private, max-age=86400" },
        });
      }
    }
  }

  return new Response("Không tìm thấy", { status: 404 });
}
