// API cho màn hình lịch (Raspberry Pi). Mọi đường dẫn /api/* cần DEVICE_TOKEN.
//
//   GET /api/version          -> { version }                (Pi hỏi định kỳ, rất rẻ)
//   GET /api/state            -> { version, events, photos } (khi version đổi)
//   GET /api/photos/:id       -> ảnh để hiển thị (bản ~1600px nếu có, không thì ảnh gốc)

import { Env } from "./auth";
import { activePhotos, allEvents, getPhoto, photoKey, version } from "./db";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export async function handleApi(req: Request, env: Env, path: string): Promise<Response> {
  if (req.method !== "GET") return json({ error: "method not allowed" }, 405);

  if (path === "/api/version") {
    return json({ version: await version(env.DB) });
  }

  if (path === "/api/state") {
    const [v, events, photos] = await Promise.all([version(env.DB), allEvents(env.DB), activePhotos(env.DB)]);
    return json({
      version: v,
      events: events.map((e) => ({
        id: e.id,
        description: e.description,
        date: e.date,
        lunar_day: e.lunar_day,
        lunar_month: e.lunar_month,
        lunar_year: e.lunar_year,
        is_recurring: e.is_recurring === 1,
      })),
      photos: photos.map((p) => ({
        id: p.id,
        // Pi dùng chuỗi này để biết ảnh trong cache còn đúng không
        rev: `${p.updated_at}|${p.has_display ? "d" : "o"}`,
      })),
    });
  }

  const m = path.match(/^\/api\/photos\/(\d+)$/);
  if (m) {
    const photo = await getPhoto(env.DB, Number(m[1]));
    if (!photo || !photo.is_active) return json({ error: "not found" }, 404);
    const key = photo.has_display ? photoKey(photo, "display") : photoKey(photo, "original");
    const obj = await env.PHOTOS.get(key);
    if (!obj) return json({ error: "not found" }, 404);
    return new Response(obj.body, {
      headers: {
        "content-type": photo.has_display ? "image/jpeg" : photo.content_type,
        "content-length": String(obj.size),
        "cache-control": "private, no-store",
      },
    });
  }

  return json({ error: "not found" }, 404);
}
