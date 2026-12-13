-- Cơ sở dữ liệu D1 (SQLite) cho Smart Calendar.
-- Chạy được nhiều lần (IF NOT EXISTS).

-- Mỗi sự kiện là ngày dương lịch (cột date) HOẶC ngày âm lịch (lunar_day, lunar_month).
--   Sinh nhật bố 20/12 hằng năm:  date = '1970-12-20', is_recurring = 1
--   Giỗ ông nội 8/11 âm hằng năm: lunar_day = 8, lunar_month = 11, is_recurring = 1
--   Tất niên 23/12 âm năm 2026:   lunar_day = 23, lunar_month = 12, lunar_year = 2026
CREATE TABLE IF NOT EXISTS events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    description  TEXT    NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 200),
    -- ngày dương lịch YYYY-MM-DD; date(date) = date chỉ đúng khi là ngày có thật (không nhận 2026-02-31)
    date         TEXT    CHECK (date IS NULL OR (date = date(date) AND date BETWEEN '1900-01-01' AND '2100-12-31')),
    lunar_day    INTEGER CHECK (lunar_day BETWEEN 1 AND 30),
    lunar_month  INTEGER CHECK (lunar_month BETWEEN 1 AND 12),
    lunar_year   INTEGER CHECK (lunar_year BETWEEN 1901 AND 2099), -- NULL khi lặp lại hằng năm
    is_recurring INTEGER NOT NULL DEFAULT 0 CHECK (is_recurring IN (0, 1)),
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK (
        (date IS NOT NULL AND lunar_day IS NULL AND lunar_month IS NULL AND lunar_year IS NULL)
        OR (date IS NULL AND lunar_day IS NOT NULL AND lunar_month IS NOT NULL
            AND (is_recurring = 1 OR lunar_year IS NOT NULL))
    )
);
CREATE INDEX IF NOT EXISTS events_date ON events(date);

CREATE TABLE IF NOT EXISTS photos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    r2_prefix     TEXT    NOT NULL UNIQUE CHECK (r2_prefix GLOB 'photos/*/'), -- thư mục trong R2: photos/<uuid>/
    original_name TEXT    NOT NULL DEFAULT '' CHECK (length(original_name) <= 200),
    content_type  TEXT    NOT NULL CHECK (content_type IN (
                      'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp',
                      'image/heic', 'image/heif', 'image/avif')),
    size          INTEGER NOT NULL CHECK (size BETWEEN 1 AND 52428800), -- ảnh gốc, tối đa 50 MB
    has_original  INTEGER NOT NULL DEFAULT 0 CHECK (has_original IN (0, 1)),
    has_display   INTEGER NOT NULL DEFAULT 0 CHECK (has_display IN (0, 1)),  -- bản ~1600px do trình duyệt tạo, Pi tải bản này
    has_thumb     INTEGER NOT NULL DEFAULT 0 CHECK (has_thumb IN (0, 1)),    -- ảnh nhỏ cho trang quản trị
    is_active     INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),    -- 1 khi tải lên xong và đang bật
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK (is_active = 0 OR has_original = 1)
);

-- Số phiên bản dữ liệu: tăng mỗi khi events/photos thay đổi.
-- Pi chỉ hỏi số này định kỳ (rẻ), thấy đổi mới tải lại toàn bộ.
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value INTEGER NOT NULL
);
INSERT OR IGNORE INTO meta (key, value) VALUES ('version', 1);

CREATE TRIGGER IF NOT EXISTS events_ins AFTER INSERT ON events
BEGIN UPDATE meta SET value = value + 1 WHERE key = 'version'; END;
CREATE TRIGGER IF NOT EXISTS events_upd AFTER UPDATE ON events
BEGIN UPDATE meta SET value = value + 1 WHERE key = 'version'; END;
CREATE TRIGGER IF NOT EXISTS events_del AFTER DELETE ON events
BEGIN UPDATE meta SET value = value + 1 WHERE key = 'version'; END;

CREATE TRIGGER IF NOT EXISTS photos_ins AFTER INSERT ON photos
BEGIN UPDATE meta SET value = value + 1 WHERE key = 'version'; END;
CREATE TRIGGER IF NOT EXISTS photos_upd AFTER UPDATE ON photos
BEGIN UPDATE meta SET value = value + 1 WHERE key = 'version'; END;
CREATE TRIGGER IF NOT EXISTS photos_del AFTER DELETE ON photos
BEGIN UPDATE meta SET value = value + 1 WHERE key = 'version'; END;
