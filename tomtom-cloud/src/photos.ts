// Vòng đời của ảnh: nhận file, trạng thái, lưu trong D1 + R2, chọn bản để trả về.
// admin.ts và api.ts chỉ gọi các hàm ở đây, không tự đọc cột has_*/is_active hay ghép khoá R2.
//
// Trạng thái (xem GLOSSARY.md): ảnh chưa có bản hiển thị là "chưa xong" và không bật được,
// với mọi loại ảnh. Nhờ vậy màn hình lịch không bao giờ phải giải mã ảnh gốc (Pi Zero 2 W chỉ có 512 MB RAM).

import type { Env } from "./auth";
import { cleanText, LIMITS } from "./validate";

/** Loại ảnh gốc được nhận. Phải khớp CHECK (content_type) trong schema.sql. */
export const PHOTO_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp",
  "image/heic", "image/heif", "image/avif",
];
/** Dung lượng tối đa của từng bản. `original` phải khớp CHECK (size) trong schema.sql. */
export const PHOTO_MAX = {
  original: 50 * 1024 * 1024,
  display: 10 * 1024 * 1024,
  thumb: 2 * 1024 * 1024,
};

/** Ảnh gốc, bản hiển thị (~1600px, cho màn hình lịch), ảnh nhỏ (~480px, cho trang quản trị). */
export type PhotoKind = keyof typeof PHOTO_MAX;
export type PhotoState = "incomplete" | "on" | "off";
export interface Photo { id: number; size: number; state: PhotoState }

/** Yêu cầu bị từ chối; `message` là lời báo cho người dùng, `status` là mã HTTP. */
export class PhotoError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

interface Row {
  id: number;
  r2_prefix: string;
  content_type: string;
  size: number;
  has_original: number;
  has_display: number;
  has_thumb: number;
  is_active: number;
}

const stateOf = (p: Row): PhotoState => (!p.has_display ? "incomplete" : p.is_active ? "on" : "off");

const keyOf = (p: Row, kind: PhotoKind) => p.r2_prefix + (kind === "original" ? "original" : `${kind}.jpg`);

async function find(env: Env, id: number): Promise<Row> {
  const row = await env.DB.prepare("SELECT * FROM photos WHERE id = ?").bind(id).first<Row>();
  if (!row) throw new PhotoError("Không tìm thấy ảnh.", 404);
  return row;
}

async function remove(env: Env, p: Row) {
  await env.PHOTOS.delete([keyOf(p, "original"), keyOf(p, "display"), keyOf(p, "thumb")]);
  await env.DB.prepare("DELETE FROM photos WHERE id = ?").bind(p.id).run();
}

// ---------------------------------------------------------------- xem

/** Mọi ảnh, mới nhất trước. */
export async function listPhotos(env: Env): Promise<Photo[]> {
  const { results } = await env.DB.prepare("SELECT * FROM photos ORDER BY created_at DESC, id DESC").all<Row>();
  return results.map((p) => ({ id: p.id, size: p.size, state: stateOf(p) }));
}

/** Ảnh đang bật, theo thứ tự trình chiếu. `rev` đổi thì màn hình lịch phải tải lại ảnh đó. */
export async function listSlides(env: Env): Promise<{ id: number; rev: string }[]> {
  const { results } = await env.DB
    .prepare("SELECT id, updated_at AS rev FROM photos WHERE is_active = 1 AND has_display = 1 ORDER BY created_at, id")
    .all<{ id: number; rev: string }>();
  return results;
}

export interface PhotoFile { type: string; object: R2ObjectBody }

async function read(env: Env, p: Row, kind: PhotoKind): Promise<PhotoFile> {
  const object = p[`has_${kind}`] ? await env.PHOTOS.get(keyOf(p, kind)) : null;
  if (!object) throw new PhotoError("Không tìm thấy ảnh.", 404);
  return { type: kind === "original" ? p.content_type : "image/jpeg", object };
}

/** File cho màn hình lịch: bản hiển thị của ảnh đang bật. */
export async function readSlide(env: Env, id: number): Promise<PhotoFile> {
  const p = await find(env, id);
  if (stateOf(p) !== "on") throw new PhotoError("Không tìm thấy ảnh.", 404);
  return read(env, p, "display");
}

/** File cho danh sách ở trang quản trị: ảnh nhỏ, thiếu thì bản hiển thị. */
export async function readThumb(env: Env, id: number): Promise<PhotoFile> {
  const p = await find(env, id);
  return read(env, p, p.has_thumb ? "thumb" : "display");
}

export async function readOriginal(env: Env, id: number): Promise<PhotoFile> {
  return read(env, await find(env, id), "original");
}

// ---------------------------------------------------------------- tải lên

/** Bước 1: khai báo ảnh ({ name, type, size } do trình duyệt gửi). Trả về id. */
export async function createPhoto(env: Env, raw: unknown): Promise<number> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new PhotoError("Thông tin ảnh không hợp lệ.");
  const r = raw as Record<string, unknown>;
  // Chỉ giữ tên file, bỏ đường dẫn nếu trình duyệt gửi kèm
  const baseName = typeof r.name === "string" ? r.name.split(/[\\/]/).pop() : r.name;
  const name = cleanText(baseName, LIMITS.fileNameMax, "Tên file");
  if (!name.ok) throw new PhotoError(name.error);
  const type = typeof r.type === "string" ? r.type.toLowerCase() : "";
  if (!PHOTO_TYPES.includes(type)) throw new PhotoError("Chỉ nhận ảnh JPEG, PNG, WebP, GIF, BMP, HEIC hoặc AVIF.");
  const size = r.size;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) throw new PhotoError("Dung lượng ảnh không hợp lệ.");
  if (size > PHOTO_MAX.original) throw new PhotoError(`Ảnh lớn hơn ${PHOTO_MAX.original / 1048576} MB.`);

  const row = await env.DB
    .prepare("INSERT INTO photos (r2_prefix, original_name, content_type, size) VALUES (?, ?, ?, ?) RETURNING id")
    .bind(`photos/${crypto.randomUUID()}/`, name.value, type, size)
    .first<{ id: number }>();
  return row!.id;
}

/** Bước 2: lưu một bản của ảnh. Ảnh gốc trước, rồi bản hiển thị và ảnh nhỏ; mỗi bản một lần, trước khi hoàn tất. */
export async function storeFile(
  env: Env, id: number, kind: PhotoKind, body: ReadableStream<Uint8Array> | null, len: number,
): Promise<void> {
  const p = await find(env, id);
  if (p.is_active) throw new PhotoError("Ảnh đã tải lên xong, không ghi đè được.", 409);
  if (p[`has_${kind}`]) throw new PhotoError("Đã tải lên rồi.", 409);
  if (kind !== "original" && !p.has_original) throw new PhotoError("Cần tải ảnh gốc trước.", 409);

  if (!body || !Number.isInteger(len) || len < 1) throw new PhotoError("Thiếu dung lượng file.", 411);
  if (len > PHOTO_MAX[kind]) throw new PhotoError(`File lớn hơn ${PHOTO_MAX[kind] / 1048576} MB.`, 413);
  if (kind === "original" && len !== p.size) throw new PhotoError("Dung lượng không khớp với lúc khai báo.");

  // Kiểm tra nội dung thật của file, không tin header trình duyệt gửi
  const { head, stream } = await peekStream(body, 16);
  const type = kind === "original" ? p.content_type : "image/jpeg";
  if (!typeMatches(type, sniffImage(head))) {
    stream.cancel().catch(() => {});
    if (kind !== "original") throw new PhotoError("Bản thu nhỏ phải là JPEG.", 415);
    await remove(env, p); // bỏ ảnh tải dở, không để rác trong danh sách
    throw new PhotoError("Nội dung file không phải ảnh đúng loại đã khai báo.", 415);
  }
  // FixedLengthStream bảo đảm R2 nhận đúng `len` byte, không hơn
  const fixed = new FixedLengthStream(len);
  stream.pipeTo(fixed.writable).catch(() => {});
  await env.PHOTOS.put(keyOf(p, kind), fixed.readable, { httpMetadata: { contentType: type } });
  await env.DB.prepare(`UPDATE photos SET has_${kind} = 1, updated_at = datetime('now') WHERE id = ?`).bind(id).run();
}

/** Bước 3: hoàn tất và bật ảnh. Không có bản hiển thị thì huỷ ảnh. */
export async function finishUpload(env: Env, id: number): Promise<void> {
  const p = await find(env, id);
  if (stateOf(p) === "on") return;
  if (!p.has_original) throw new PhotoError("Chưa tải ảnh gốc.", 409);
  if (!p.has_display) {
    await remove(env, p);
    throw new PhotoError("Không có bản hiển thị: trình duyệt không đọc được ảnh này hoặc mạng bị ngắt. Hãy thử lại, hoặc xuất ảnh ra JPEG rồi tải lên.", 422);
  }
  await env.DB.prepare("UPDATE photos SET is_active = 1, updated_at = datetime('now') WHERE id = ?").bind(id).run();
}

// ---------------------------------------------------------------- bật/tắt, xoá

export async function togglePhoto(env: Env, id: number): Promise<void> {
  if (stateOf(await find(env, id)) === "incomplete") throw new PhotoError("Ảnh chưa tải lên xong.", 409);
  await env.DB.prepare("UPDATE photos SET is_active = 1 - is_active, updated_at = datetime('now') WHERE id = ?").bind(id).run();
}

/** Xoá hẳn, không khôi phục được. */
export async function deletePhoto(env: Env, id: number): Promise<void> {
  await remove(env, await find(env, id));
}

// ---------------------------------------------------------------- nhận dạng file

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

/** Nhận dạng loại ảnh từ vài byte đầu file (không tin vào tên hay header trình duyệt gửi). */
function sniffImage(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && ascii(1, 4) === "PNG" && b[0] === 0x89) return "image/png";
  if (b.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) return "image/gif";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (b.length >= 2 && ascii(0, 2) === "BM") return "image/bmp";
  if (b.length >= 12 && ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis"].includes(brand)) return "image/heic";
    if (brand === "mif1" || brand === "msf1") return "image/heif";
  }
  return null;
}

/** Loại đã khai báo có khớp loại nhận dạng được không. HEIC, HEIF và AVIF dùng chung vỏ ISO-BMFF
 *  (nhãn "ftyp" thay đổi tuỳ máy) nên coi là một nhóm. */
function typeMatches(declared: string, sniffed: string | null): boolean {
  if (!sniffed) return false;
  const family = (t: string) => (["image/heic", "image/heif", "image/avif"].includes(t) ? "isobmff" : t);
  return family(declared) === family(sniffed);
}
