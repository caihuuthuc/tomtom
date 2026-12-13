// Kiểm tra mọi dữ liệu người dùng gửi lên trang quản trị.
// Nguyên tắc: không tự sửa hay cắt bớt dữ liệu sai — trả lỗi rõ ràng để người dùng nhập lại.
// Bảng D1 (schema.sql) có thêm ràng buộc CHECK làm lớp chặn cuối.

import { lunarToSolar } from "./lunar";

export const LIMITS = {
  descriptionMax: 200,
  fileNameMax: 200,
  yearMin: 1900, // bộ đổi âm lịch hỗ trợ 1900–2100
  yearMax: 2100,
  lunarYearMin: 1901,
  lunarYearMax: 2099,
  formBodyMax: 16 * 1024,
  jsonBodyMax: 4 * 1024,
  originalMax: 50 * 1024 * 1024,
  displayMax: 10 * 1024 * 1024,
  thumbMax: 2 * 1024 * 1024,
};

/** Loại ảnh gốc được nhận. Pi đọc được JPEG, PNG, WebP, GIF, BMP; HEIC/HEIF/AVIF chỉ nhận
 *  khi trình duyệt tạo được bản hiển thị JPEG (kiểm tra lúc hoàn tất tải lên). */
export const ORIGINAL_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp",
  "image/heic", "image/heif", "image/avif",
] as const;
export const PI_READABLE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"];

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

// ---------------------------------------------------------------- chữ

// Ký tự điều khiển và ký tự vô hình (zero-width, đổi chiều chữ, BOM…). Viết bằng mã \u để file chỉ chứa ASCII ở đây.
const CONTROL_CHARS = new RegExp("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u2028-\\u202E\\u2060-\\u206F\\uFEFF]", "g");

/** Chuẩn hoá chữ: NFC (để "ộ" gõ kiểu tổ hợp và kiểu dựng sẵn là một), bỏ ký tự điều khiển,
 *  gộp khoảng trắng. Quá dài thì báo lỗi, không cắt. */
export function cleanText(raw: unknown, max: number, label: string, required = true): Result<string> {
  if (raw !== null && raw !== undefined && typeof raw !== "string") return fail(`${label} không hợp lệ.`);
  const s = String(raw ?? "")
    .normalize("NFC")
    .replace(CONTROL_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (required && !s) return fail(`Chưa nhập ${label.toLowerCase()}.`);
  if ([...s].length > max) return fail(`${label} dài quá ${max} ký tự.`);
  return ok(s);
}

/** Số nguyên viết bằng chữ số (không nhận "8.0", "1e1", " 8", "-0"…) trong khoảng [min, max]. */
export function strictInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
}

/** Ngày dương dạng YYYY-MM-DD, là ngày có thật (không nhận 31/2) và trong 1900–2100. */
export function isoDate(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const t = Date.parse(raw + "T00:00:00Z");
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== raw) return null;
  const y = Number(raw.slice(0, 4));
  return y >= LIMITS.yearMin && y <= LIMITS.yearMax ? raw : null;
}

// ---------------------------------------------------------------- sự kiện

export type EventInput = {
  description: string;
  date: string | null;
  lunar_day: number | null;
  lunar_month: number | null;
  lunar_year: number | null;
  is_recurring: number;
};

type Fields = { get(name: string): unknown };

export function parseEvent(f: Fields): Result<EventInput> {
  const desc = cleanText(f.get("description"), LIMITS.descriptionMax, "Tên sự kiện");
  if (!desc.ok) return desc;

  const rec = f.get("is_recurring");
  if (rec !== null && rec !== undefined && rec !== "on") return fail("Giá trị \"Lặp lại hằng năm\" không hợp lệ.");
  const is_recurring = rec === "on" ? 1 : 0;

  const cal = f.get("cal");
  if (cal === "lunar") {
    const day = strictInt(f.get("lday"), 1, 30);
    const month = strictInt(f.get("lmonth"), 1, 12);
    if (day === null) return fail("Ngày âm lịch phải từ 1 đến 30.");
    if (month === null) return fail("Tháng âm lịch phải từ 1 đến 12.");
    let lunar_year: number | null = null;
    if (!is_recurring) {
      lunar_year = strictInt(f.get("lyear"), LIMITS.lunarYearMin, LIMITS.lunarYearMax);
      if (lunar_year === null) return fail(`Năm âm lịch phải từ ${LIMITS.lunarYearMin} đến ${LIMITS.lunarYearMax}.`);
      if (!lunarToSolar(day, month, lunar_year)) return fail("Không tìm được ngày dương ứng với ngày âm này.");
    }
    return ok({ description: desc.value, date: null, lunar_day: day, lunar_month: month, lunar_year, is_recurring });
  }
  if (cal === "solar" || cal === null || cal === undefined) {
    const date = isoDate(f.get("date"));
    if (!date) return fail(`Ngày dương lịch không hợp lệ (phải là ngày có thật, năm ${LIMITS.yearMin}–${LIMITS.yearMax}).`);
    return ok({ description: desc.value, date, lunar_day: null, lunar_month: null, lunar_year: null, is_recurring });
  }
  return fail("Loại lịch không hợp lệ.");
}

// ---------------------------------------------------------------- ảnh

export type PhotoMeta = { name: string; type: (typeof ORIGINAL_TYPES)[number]; size: number };

export function parsePhotoMeta(raw: unknown): Result<PhotoMeta> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("Thông tin ảnh không hợp lệ.");
  const r = raw as Record<string, unknown>;
  // Chỉ giữ tên file, bỏ đường dẫn nếu trình duyệt gửi kèm
  const baseName = typeof r.name === "string" ? r.name.split(/[\\/]/).pop() : r.name;
  const name = cleanText(baseName, LIMITS.fileNameMax, "Tên file");
  if (!name.ok) return name;
  const type = typeof r.type === "string" ? r.type.toLowerCase() : "";
  if (!(ORIGINAL_TYPES as readonly string[]).includes(type)) {
    return fail("Chỉ nhận ảnh JPEG, PNG, WebP, GIF, BMP, HEIC hoặc AVIF.");
  }
  const size = r.size;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) return fail("Dung lượng ảnh không hợp lệ.");
  if (size > LIMITS.originalMax) return fail("Ảnh lớn hơn 50 MB.");
  return ok({ name: name.value, type: type as PhotoMeta["type"], size });
}

/** Nhận dạng loại ảnh từ vài byte đầu file (không tin vào tên hay header trình duyệt gửi). */
export function sniffImage(b: Uint8Array): string | null {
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
 *  (nhãn "ftyp" thay đổi tuỳ máy) nên coi là một nhóm; nhóm này luôn cần bản hiển thị JPEG. */
export function typeMatches(declared: string, sniffed: string | null): boolean {
  if (!sniffed) return false;
  const family = (t: string) => (["image/heic", "image/heif", "image/avif"].includes(t) ? "isobmff" : t);
  return family(declared) === family(sniffed);
}
