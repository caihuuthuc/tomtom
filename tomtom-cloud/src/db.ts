// Truy vấn D1 dùng chung cho API và trang quản trị.

export interface EventRow {
  id: number;
  description: string;
  date: string | null;         // YYYY-MM-DD, sự kiện dương lịch
  lunar_day: number | null;    // sự kiện âm lịch
  lunar_month: number | null;
  lunar_year: number | null;   // NULL khi lặp lại hằng năm
  is_recurring: number;
  created_at: string;          // YYYY-MM-DD HH:MM:SS, giờ UTC
}

const EVENT_COLS = "id, description, date, lunar_day, lunar_month, lunar_year, is_recurring, created_at";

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
