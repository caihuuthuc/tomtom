// Smart Calendar trên Cloudflare Workers.
//   /api/*  : API cho màn hình lịch (Pi), xác thực bằng DEVICE_TOKEN
//   còn lại : trang quản trị, xác thực bằng Cloudflare Access

import { handleAdmin } from "./admin";
import { handleApi } from "./api";
import { adminUser, deviceAuthorized, Env } from "./auth";

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;

    if (path.startsWith("/api/")) {
      if (!(await deviceAuthorized(req, env))) {
        return new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return handleApi(req, env, path);
    }

    const user = await adminUser(req, env);
    if (!user) {
      return new Response("Cần đăng nhập qua Cloudflare Access.", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    return handleAdmin(req, env, user, path);
  },
} satisfies ExportedHandler<Env>;
