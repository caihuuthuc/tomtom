use sqlx::{FromRow, PgPool, Pool, Postgres};
use sqlx::postgres::PgListener;
use serde::{Serialize, Deserialize};
use chrono::{NaiveDate, Months};
use tauri::{AppHandle, Emitter};
use std::fmt;

use crate::{date::SolarDate, date::get_solar_date_from_naive_date, lunar::LunarDate, lunar::convert_solar_to_lunar};

// Struct ánh xạ trực tiếp với bảng events trong PostgreSQL
#[derive(Debug, FromRow, Clone, Deserialize)]
pub struct EventEntity {
    pub id: i32,
    pub description: Option<String>,
    pub is_lunar: bool,
    pub is_recurring: bool,
    pub date: NaiveDate
}

#[derive(Debug, Serialize, Clone)]
pub struct EventResponse {
    pub id: i32,
    pub description: Option<String>,
    pub solar_date: SolarDate,
    pub days_left: i64,           // Số ngày còn lại tính từ hôm nay
    pub lunar_date: LunarDate
}

impl fmt::Display for EventEntity {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Event {{ id: {}, description: {}, date: {} }}",
            self.id, self.description.clone().unwrap_or_default(), self.date
        )
    }
}

pub struct Database;

impl Database {
    // Hàm khởi tạo kết nối Pool tới PostgreSQL
    pub async fn connect(database_url: String) -> Result<Pool<Postgres>, sqlx::Error> {
        PgPool::connect(&database_url).await
    }

    fn process_raw_event_entity(in_raw_event_entity: EventEntity, in_today: NaiveDate) -> EventResponse {
        let target_date = in_raw_event_entity.date;
        let days_left = (target_date - in_today).num_days();
        let solar_date = get_solar_date_from_naive_date(target_date);
        let lunar_date = convert_solar_to_lunar(solar_date.day, solar_date.month, solar_date.year);

        EventResponse {
            id: in_raw_event_entity.id,
            description: in_raw_event_entity.description,
            solar_date: solar_date,
            days_left,
            lunar_date: lunar_date.unwrap(),
        }
    }

    // Hàm truy vấn danh sách sự kiện cho ngày hiện tại (Xử lý cả lặp lại & một lần)
    pub async fn get_upcoming_events(
        pool: &Pool<Postgres>,
        current_solar_date: NaiveDate,
        next_month_solar_date: NaiveDate
    ) -> Result<Vec<EventResponse>, sqlx::Error> {
        let query = r#"
            SELECT id, description, is_lunar, is_recurring, date 
            FROM events
            WHERE date BETWEEN $1 AND $2
            ORDER BY date
        "#;

        let raw_events = sqlx::query_as::<_, EventEntity>(query)
            .bind(current_solar_date) // $1
            .bind(next_month_solar_date)        // $2
            .fetch_all(pool)
            .await?;

        let today = chrono::Local::now().date_naive();
        let processed_events: Vec<EventResponse> = raw_events.clone().into_iter().map(|entity| {
            Self::process_raw_event_entity(entity, today)
        }).collect();

        Ok(processed_events)
    }

    pub async fn start_global_db_listener(database_url: String, app_handle: AppHandle) {
        let mut listener = PgListener::connect(&database_url).await.expect("Unable to connect to listener");

        let channels = ["events_changed", "photos_changed"];
        for channel in channels {
            listener.listen(channel).await.expect("Unable to listen '{channel}' channel");
        }

        loop {
            if let Ok(notification) = listener.recv().await {
                if let Err(e) = app_handle.emit(notification.channel(), "0") {
                    eprintln!("Error occurs when send new event to UI: {}", e);
                }
            }
        }
    }
}


#[tauri::command]
pub async fn get_upcoming_events_handler(
    pool: tauri::State<'_, Pool<Postgres>>,
) -> Result<Vec<EventResponse>, String> {
    let now = chrono::Utc::now().with_timezone(&chrono_tz::Asia::Ho_Chi_Minh);
    let today = now.date_naive();

    let next_month_date = today.checked_add_months(Months::new(1))
        .unwrap_or(today);
    
    Database::get_upcoming_events(&pool, today, next_month_date)
        .await
        .map_err(|e| e.to_string())
}
