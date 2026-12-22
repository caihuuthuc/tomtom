import { env, exports } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, test } from "vitest";
import SCHEMA from "../schema.sql?raw";
import {
  createPhoto, deletePhoto, finishUpload, listPhotos, listSlides, PHOTO_MAX, PHOTO_TYPES,
  PhotoKind, readOriginal, readSlide, readThumb, storeFile, togglePhoto,
} from "../src/photos";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(20).fill(1)]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(20).fill(2)]);
const HEIC = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic"), ...Array(20).fill(3)]);

beforeAll(async () => {
  // Bỏ chú thích rồi tách câu lệnh ở dấu ; cuối dòng (dấu ; trong trigger nằm giữa dòng)
  const statements = SCHEMA.replace(/--.*$/gm, "").split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
});

beforeEach(async () => {
  for (const p of await listPhotos(env)) await deletePhoto(env, p.id);
});

const create = (type: string, bytes: Uint8Array) => createPhoto(env, { name: "a", type, size: bytes.length });
const store = (id: number, kind: PhotoKind, bytes: Uint8Array) => storeFile(env, id, kind, new Blob([bytes]).stream(), bytes.length);
const states = async () => (await listPhotos(env)).map((p) => p.state);
const refused = (p: Promise<unknown>, status: number) => expect(p).rejects.toMatchObject({ name: "Error", status });
const stored = async () => (await env.PHOTOS.list()).objects.length;

async function upload() {
  const id = await create("image/png", PNG);
  await store(id, "original", PNG);
  await store(id, "display", JPEG);
  await store(id, "thumb", JPEG);
  await finishUpload(env, id);
  return id;
}

test("tải lên đủ các bước thì ảnh được trình chiếu, file giữ nguyên từng byte", async () => {
  const id = await upload();
  expect(await states()).toEqual(["on"]);
  expect((await listSlides(env)).map((s) => s.id)).toEqual([id]);

  const slide = await readSlide(env, id);
  expect(slide.type).toBe("image/jpeg");
  expect(new Uint8Array(await slide.object.arrayBuffer())).toEqual(JPEG);
  const original = await readOriginal(env, id);
  expect(original.type).toBe("image/png");
  expect(new Uint8Array(await original.object.arrayBuffer())).toEqual(PNG);
});

test.each([["image/heic", HEIC], ["image/png", PNG]])("%s tải dở sau ảnh gốc: chưa xong, không bật được", async (type, bytes) => {
  const id = await create(type, bytes);
  await store(id, "original", bytes);
  expect(await states()).toEqual(["incomplete"]);
  await refused(togglePhoto(env, id), 409);
  await refused(readSlide(env, id), 404);
  expect(await listSlides(env)).toEqual([]);
});

test("hoàn tất mà thiếu bản hiển thị thì ảnh bị huỷ, không để lại file", async () => {
  const id = await create("image/png", PNG);
  await store(id, "original", PNG);
  await refused(finishUpload(env, id), 422);
  expect(await states()).toEqual([]);
  expect(await stored()).toBe(0);
});

test("thiếu ảnh nhỏ vẫn hoàn tất được, danh sách dùng bản hiển thị", async () => {
  const id = await create("image/png", PNG);
  await store(id, "original", PNG);
  await store(id, "display", JPEG);
  await finishUpload(env, id);
  const thumb = await readThumb(env, id);
  expect(new Uint8Array(await thumb.object.arrayBuffer())).toEqual(JPEG);
});

test("tắt rồi bật lại", async () => {
  const id = await upload();
  await togglePhoto(env, id);
  expect(await states()).toEqual(["off"]);
  expect(await listSlides(env)).toEqual([]);
  await refused(readSlide(env, id), 404);
  await togglePhoto(env, id);
  expect(await states()).toEqual(["on"]);
});

test("xoá hẳn cả ba file", async () => {
  const id = await upload();
  expect(await stored()).toBe(3);
  await deletePhoto(env, id);
  expect(await stored()).toBe(0);
  await refused(deletePhoto(env, id), 404);
});

test("sai thứ tự hoặc ghi đè thì bị từ chối", async () => {
  const id = await create("image/png", PNG);
  await refused(store(id, "display", JPEG), 409);
  await refused(finishUpload(env, id), 409);
  await store(id, "original", PNG);
  await refused(store(id, "original", PNG), 409);
  await store(id, "display", JPEG);
  await finishUpload(env, id);
  await refused(store(id, "thumb", JPEG), 409);
});

test("nội dung không đúng loại: ảnh gốc sai thì huỷ ảnh, bản hiển thị phải là JPEG", async () => {
  const fake = await create("image/jpeg", PNG);
  await refused(store(fake, "original", PNG), 415);
  expect(await states()).toEqual([]);

  const id = await create("image/png", PNG);
  await store(id, "original", PNG);
  await refused(store(id, "display", PNG), 415);
  expect(await states()).toEqual(["incomplete"]);
});

test("khai báo và dung lượng sai", async () => {
  await refused(createPhoto(env, { name: "a", type: "application/pdf", size: 1 }), 400);
  await refused(createPhoto(env, { name: "a", type: "image/png", size: PHOTO_MAX.original + 1 }), 400);
  await refused(createPhoto(env, null), 400);
  const id = await create("image/png", PNG);
  await refused(storeFile(env, id, "original", new Blob([PNG]).stream(), PNG.length + 1), 400);
  await refused(storeFile(env, id, "original", null, NaN), 411);
});

test("schema.sql cho phép đúng các loại ảnh và dung lượng của photos.ts", () => {
  const types = SCHEMA.match(/content_type IN \(([^)]*)\)/)![1].match(/[a-z]+\/[a-z]+/g);
  expect(types).toEqual(PHOTO_TYPES);
  expect(Number(SCHEMA.match(/size BETWEEN 1 AND (\d+)/)![1])).toBe(PHOTO_MAX.original);
});

test("qua HTTP: tải lên, xem ở trang quản trị, màn hình lịch tải về", async () => {
  const origin = "http://localhost";
  const admin = (method: string, path: string, body?: BodyInit, headers = {}) =>
    exports.default.fetch(new Request(origin + path, { method, body, redirect: "manual", headers: { Origin: origin, ...headers } }));
  const pi = (path: string) =>
    exports.default.fetch(new Request(origin + path, { headers: { Authorization: "Bearer test-device-token-123" } }));

  const created = await admin("POST", "/photos/new", JSON.stringify({ name: "a.png", type: "image/png", size: PNG.length }), { "content-type": "application/json" });
  const { id } = await created.json<{ id: number }>();
  const put = (kind: string, bytes: Uint8Array) => admin("PUT", `/photos/${id}/${kind}`, bytes, { "content-length": String(bytes.length) });
  expect((await put("original", PNG)).status).toBe(204);

  const refusedToggle = await admin("POST", `/photos/${id}/toggle`);
  expect([refusedToggle.status, await refusedToggle.text()]).toEqual([409, "Ảnh chưa tải lên xong."]);
  expect(await (await admin("GET", "/photos")).text()).toContain("Tải lên chưa xong");

  expect((await put("display", JPEG)).status).toBe(204);
  expect((await admin("POST", `/photos/${id}/done`)).status).toBe(204);
  const page = await (await admin("GET", "/photos")).text();
  expect(page).toContain("Đang trình chiếu");
  expect(page).toContain(`data-max="${PHOTO_MAX.original}"`);
  expect((await admin("GET", `/photos/${id}/thumb`)).status).toBe(200);

  const state = await (await pi("/api/state")).json<{ photos: { id: number; rev: string }[] }>();
  expect(state.photos).toEqual([{ id, rev: expect.any(String) }]);
  const file = await pi(`/api/photos/${id}`);
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(JPEG);

  expect((await admin("POST", `/photos/${id}/toggle`)).status).toBe(303);
  expect((await pi(`/api/photos/${id}`)).status).toBe(404);
  expect((await admin("POST", `/photos/${id}/delete`)).status).toBe(303);
  expect((await admin("GET", `/photos/${id}/thumb`)).status).toBe(404);
});
