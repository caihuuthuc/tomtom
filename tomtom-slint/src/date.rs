
use chrono::{Datelike, Weekday, NaiveDate};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct SolarDate {
    pub day: u32,
    pub month: u32,
    pub year: i32,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
    pub weekday: String
}

pub fn get_solar_date_from_naive_date(in_naive_date: NaiveDate) -> SolarDate {
    let weekday = match in_naive_date.weekday() {
        Weekday::Mon => "Thứ Hai",
        Weekday::Tue => "Thứ Ba",
        Weekday::Wed => "Thứ Tư",
        Weekday::Thu => "Thứ Năm",
        Weekday::Fri => "Thứ Sáu",
        Weekday::Sat => "Thứ Bảy",
        Weekday::Sun => "Chủ Nhật",
    };
    
    SolarDate {
        day: in_naive_date.day(),
        month: in_naive_date.month(),
        year: in_naive_date.year(),
        hour: 0,
        minute: 0,
        second: 0,
        weekday: weekday.to_string()
    }
} 

pub fn get_current_solar_date() -> SolarDate {
    let now = chrono::Utc::now().with_timezone(&chrono_tz::Asia::Ho_Chi_Minh);

    get_solar_date_from_naive_date(now.date_naive())
}
