// Truy vấn D1 dùng chung cho API và trang quản trị.

export interface EventRow {
  id: number;
  description: string;
  date: string | null;         // YYYY-MM-DD, sự kiện dương lịch
  lunar_day: number | null;    // sự kiện âm lịch
  lunar_month: number | null;
  lunar_year: number | null;   // NULL khi lặp lại hằng năm
  is_recurring: number;
}

const EVENT_COLS = "id, description, date, lunar_day, lunar_month, lunar_year, is_recurring";

export interface PhotoRow {
  id: number;
  r2_prefix: string;
  original_name: string;
  content_type: string;
  size: number;
  has_original: number;
  has_display: number;
  has_thumb: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export async function version(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'version'").first<{ value: number }>();
  return row?.value ?? 0;
}

export async function allEvents(db: D1Database): Promise<EventRow[]> {
  const { results } = await db
    .prepare(`SELECT ${EVENT_COLS} FROM events ORDER BY id`)
    .all<EventRow>();
  return results;
}

export async function getEvent(db: D1Database, id: number): Promise<EventRow | null> {
  return db
    .prepare(`SELECT ${EVENT_COLS} FROM events WHERE id = ?`)
    .bind(id)
    .first<EventRow>();
}

export async function allPhotos(db: D1Database): Promise<PhotoRow[]> {
  const { results } = await db.prepare("SELECT * FROM photos ORDER BY created_at DESC, id DESC").all<PhotoRow>();
  return results;
}

export async function activePhotos(db: D1Database): Promise<PhotoRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM photos WHERE is_active = 1 AND has_original = 1 ORDER BY created_at, id")
    .all<PhotoRow>();
  return results;
}

export async function getPhoto(db: D1Database, id: number): Promise<PhotoRow | null> {
  return db.prepare("SELECT * FROM photos WHERE id = ?").bind(id).first<PhotoRow>();
}

export function photoKey(p: PhotoRow, kind: "original" | "display" | "thumb"): string {
  return kind === "original" ? `${p.r2_prefix}original` : `${p.r2_prefix}${kind}.jpg`;
}
