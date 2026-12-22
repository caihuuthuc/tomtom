import { env, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import SCHEMA from "../schema.sql?raw";

test("/api/state kèm ngày tạo sự kiện để màn hình biết sự kiện nào mới", async () => {
  const statements = SCHEMA.replace(/--.*$/gm, "").split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
  await env.DB.prepare("INSERT INTO events (description, date) VALUES ('Giỗ ông', '2027-01-02')").run();

  const res = await exports.default.fetch("https://x/api/state", { headers: { authorization: "Bearer test-device-token-123" } });
  expect(res.status).toBe(200);
  const { events } = await res.json<{ events: { created_at: string }[] }>();
  expect(events).toHaveLength(1);
  expect(events[0].created_at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});
