CREATE TABLE IF NOT EXISTS photos (
    id SERIAL PRIMARY KEY,
    file_url TEXT NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY,
    description TEXT,
    is_lunar BOOLEAN DEFAULT FALSE,  -- Có phải lưu dạng Âm lịch: FALSE (Dương lịch) hoặc TRUE (Âm lịch)
    is_recurring BOOLEAN DEFAULT FALSE, -- Có lặp không: FALSE (Không lặp), TRUE (lặp)
    date DATE, -- Ngày diễn ra
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(100) PRIMARY KEY,
    value TEXT NOT NULL
);

-- Trigger on Events table
CREATE OR REPLACE FUNCTION notify_events_changed()
RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('events_changed', '');

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS events_changed_trigger ON events;

CREATE TRIGGER events_changed_trigger
AFTER INSERT OR UPDATE OR DELETE
ON events
FOR EACH STATEMENT
EXECUTE FUNCTION notify_events_changed();

-- Trigger on Photos table
CREATE OR REPLACE FUNCTION notify_photos_changed()
RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('photos_changed', '');

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS photos_changed_trigger ON photos;

CREATE TRIGGER photos_changed_trigger
AFTER INSERT OR UPDATE OR DELETE
ON photos
FOR EACH STATEMENT
EXECUTE FUNCTION notify_photos_changed();