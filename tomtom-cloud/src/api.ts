// API cho màn hình lịch (Raspberry Pi). Mọi đường dẫn /api/* cần DEVICE_TOKEN.
//
//   GET /api/version          -> { version }                (Pi hỏi định kỳ, rất rẻ)
//   GET /api/state            -> { version, events, photos } (khi version đổi)
//   GET /api/photos/:id       -> ảnh để hiển thị (bản ~1600px)

import { Env } from "./auth";
import { allEvents, version } from "./db";
import { listSlides, PhotoError, readSlide } from "./photos";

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
    const [v, events, photos] = await Promise.all([version(env.DB), allEvents(env.DB), listSlides(env)]);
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
        created_at: e.created_at,
      })),
      photos, // { id, rev }: Pi dùng rev để biết ảnh trong cache còn đúng không
    });
  }

  const m = path.match(/^\/api\/photos\/(\d+)$/);
  if (m) {
    try {
      const { type, object } = await readSlide(env, Number(m[1]));
      return new Response(object.body, {
        headers: {
          "content-type": type,
          "content-length": String(object.size),
          "cache-control": "private, no-store",
        },
      });
    } catch (e) {
      if (!(e instanceof PhotoError)) throw e;
      return json({ error: "not found" }, e.status);
    }
  }

  return json({ error: "not found" }, 404);
}
