// Tính lần diễn ra tiếp theo của một sự kiện.
//
// Mỗi sự kiện là ngày dương lịch (`date`) HOẶC ngày âm lịch (`lunar_day`/`lunar_month`,
// thêm `lunar_year` nếu chỉ diễn ra một lần), cộng cờ `is_recurring` (lặp lại hằng năm).
// Giống hàm nextOccurrence trong tomtom-cloud/src/lunar.ts.

use chrono::{Datelike, Days, Months, NaiveDate};

use crate::lunar::convert_solar_to_lunar;
use crate::EventRow;

pub enum When {
    Solar(NaiveDate),
    /// ngày, tháng, năm âm (None khi lặp lại hằng năm)
    Lunar(u32, u32, Option<i32>),
}

/// Một sự kiện như lưu trong cơ sở dữ liệu.
pub struct StoredEvent {
    pub id: i64,
    pub title: String,
    pub when: When,
    pub is_recurring: bool,
    pub is_new: bool,
}

impl StoredEvent {
    /// Ghép từ các cột trong bảng; `None` nếu dữ liệu không đủ.
    pub fn from_columns(
        id: i64,
        title: String,
        date: Option<NaiveDate>,
        lunar_day: Option<i64>,
        lunar_month: Option<i64>,
        lunar_year: Option<i64>,
        is_recurring: bool,
    ) -> Option<Self> {
        let when = match (date, lunar_day, lunar_month) {
            (_, Some(d), Some(m)) if (1..=30).contains(&d) && (1..=12).contains(&m) => {
                When::Lunar(d as u32, m as u32, lunar_year.map(|y| y as i32))
            }
            (Some(date), _, _) => When::Solar(date),
            _ => return None,
        };
        Some(Self { id, title, when, is_recurring, is_new: false })
    }
}

/// Các sự kiện diễn ra từ hôm nay tới một tháng sau, sắp theo ngày, đã định dạng cho giao diện.
pub fn upcoming_rows(events: impl IntoIterator<Item = StoredEvent>, today: NaiveDate) -> Vec<EventRow> {
    let until = today.checked_add_months(Months::new(1)).unwrap_or(today);
    let mut list: Vec<(NaiveDate, StoredEvent)> = events
        .into_iter()
        .filter_map(|e| next_occurrence(&e.when, e.is_recurring, today).map(|d| (d, e)))
        .filter(|(d, _)| *d <= until)
        .collect();
    list.sort_by_key(|(d, e)| (*d, e.id));
    list.into_iter().map(|(d, e)| EventRow { is_new: e.is_new, ..crate::api::event_row(&e.title, d, today) }).collect()
}

/// Lần diễn ra tiếp theo từ `today` trở đi; `None` nếu là sự kiện một lần đã qua.
pub fn next_occurrence(when: &When, is_recurring: bool, today: NaiveDate) -> Option<NaiveDate> {
    match *when {
        When::Lunar(day, month, _) if is_recurring => find_lunar(day, month, today, None),
        When::Lunar(day, month, year) => {
            let year = year?;
            let from = NaiveDate::from_ymd_opt(year, 1, 1)?;
            find_lunar(day, month, from, Some(year)).filter(|d| *d >= today)
        }
        When::Solar(date) if date >= today => Some(date),
        When::Solar(_) if !is_recurring => None,
        When::Solar(date) => {
            // 29/2 vào năm không nhuận thì lấy 28/2
            [today.year(), today.year() + 1].into_iter().find_map(|y| {
                let d = NaiveDate::from_ymd_opt(y, date.month(), date.day())
                    .or_else(|| NaiveDate::from_ymd_opt(y, date.month(), 28))?;
                (d >= today).then_some(d)
            })
        }
    }
}

/// Ngày dương đầu tiên từ `from` trở đi có ngày âm `day`/`month` (tháng thường, không nhuận).
/// Tháng thiếu (29 ngày) mà cần ngày 30 thì lấy ngày 29. `lunar_year` (nếu có) giới hạn năm âm.
pub fn find_lunar(day: u32, month: u32, from: NaiveDate, lunar_year: Option<i32>) -> Option<NaiveDate> {
    // Không dò từng ngày: mỗi vòng đổi một ngày sang âm lịch để biết đang ở tháng âm nào,
    // rồi nhảy thẳng tới tháng cần tìm (một tháng âm ≈ 29,53 ngày). Thường 2–3 vòng là tới.
    let lunar = |d: NaiveDate| convert_solar_to_lunar(d.day(), d.month(), d.year()).ok();
    let mut d = from;
    for _ in 0..40 {
        let l = lunar(d)?;
        if lunar_year.is_some_and(|y| l.year > y) {
            return None;
        }
        let start = d.checked_sub_days(Days::new(u64::from(l.day - 1)))?; // mùng 1 của tháng âm đang xét
        if !l.leap && l.month == month && lunar_year.is_none_or(|y| l.year == y) {
            let mut target = start.checked_add_days(Days::new(u64::from(day - 1)))?;
            // Tháng thiếu không có ngày 30: lấy ngày 29
            if day == 30 && lunar(target)?.day != 30 {
                target = start.checked_add_days(Days::new(28))?;
            }
            if target >= from {
                return Some(target);
            }
        }
        // Số tháng âm cần nhảy; đang ở đúng tháng (đã qua, hoặc là tháng nhuận) thì sang năm sau.
        // Có tháng nhuận xen giữa thì sẽ dừng sớm một tháng, vòng sau tự nhảy tiếp.
        let k = match (month + 12 - l.month) % 12 {
            0 => 12,
            k => k,
        };
        let jump = (29.53 * f64::from(k)).round() as u64 + 2; // rơi vào khoảng mùng 2–3 của tháng đích
        d = start.checked_add_days(Days::new(jump))?;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    fn solar(date: NaiveDate) -> When {
        When::Solar(date)
    }

    #[test]
    fn one_time() {
        let today = d(2026, 12, 13);
        assert_eq!(next_occurrence(&solar(d(2026, 12, 20)), false, today), Some(d(2026, 12, 20)));
        assert_eq!(next_occurrence(&solar(d(2026, 12, 12)), false, today), None);
        // Tất niên 23/12 âm năm Bính Ngọ (2026) = 30/1/2027
        assert_eq!(next_occurrence(&When::Lunar(23, 12, Some(2026)), false, today), Some(d(2027, 1, 30)));
        assert_eq!(next_occurrence(&When::Lunar(1, 1, Some(2026)), false, today), None);
    }

    #[test]
    fn yearly_solar() {
        let today = d(2026, 12, 13);
        assert_eq!(next_occurrence(&solar(d(2020, 12, 13)), true, today), Some(d(2026, 12, 13)));
        assert_eq!(next_occurrence(&solar(d(2020, 12, 12)), true, today), Some(d(2027, 12, 12)));
        assert_eq!(next_occurrence(&solar(d(2024, 2, 29)), true, today), Some(d(2027, 2, 28)));
    }

    #[test]
    fn yearly_lunar() {
        let today = d(2026, 12, 13);
        assert_eq!(next_occurrence(&When::Lunar(8, 11, None), true, today), Some(d(2026, 12, 16)));
        assert_eq!(next_occurrence(&When::Lunar(5, 11, None), true, today), Some(today));
        assert_eq!(next_occurrence(&When::Lunar(1, 1, None), true, today), Some(d(2027, 2, 6)));
    }

    #[test]
    fn lunar_30_in_short_month() {
        // tháng Chạp năm Giáp Thìn chỉ có 29 ngày: 29 Chạp = 28/1/2025
        assert_eq!(find_lunar(30, 12, d(2025, 1, 1), None), Some(d(2025, 1, 28)));
    }

    #[test]
    fn skips_leap_month() {
        // 2025 có tháng 6 nhuận: 1/6 thường là 25/6/2025, không phải 25/7 (1/6 nhuận)
        assert_eq!(find_lunar(1, 6, d(2025, 6, 1), None), Some(d(2025, 6, 25)));
    }

    /// Cách cũ: dò từng ngày. Dùng để kiểm tra cách nhảy theo tháng cho cùng kết quả.
    fn find_lunar_slow(day: u32, month: u32, from: NaiveDate, lunar_year: Option<i32>) -> Option<NaiveDate> {
        let mut d = from;
        for _ in 0..800 {
            let l = convert_solar_to_lunar(d.day(), d.month(), d.year()).ok()?;
            if lunar_year.is_some_and(|y| l.year > y) {
                return None;
            }
            if !l.leap && l.month == month && lunar_year.is_none_or(|y| l.year == y) {
                if l.day == day {
                    return Some(d);
                }
                let next = d.checked_add_days(Days::new(1))?;
                if day == 30 && l.day == 29 && convert_solar_to_lunar(next.day(), next.month(), next.year()).ok()?.day == 1 {
                    return Some(d);
                }
            }
            d = d.checked_add_days(Days::new(1))?;
        }
        None
    }

    #[test]
    fn month_jump_matches_day_by_day() {
        let mut from = d(2023, 1, 3);
        while from < d(2031, 1, 1) {
            for month in 1..=12 {
                for day in [1, 2, 14, 15, 28, 29, 30] {
                    assert_eq!(
                        find_lunar(day, month, from, None),
                        find_lunar_slow(day, month, from, None),
                        "ngày {day} tháng {month} từ {from}"
                    );
                }
            }
            from = from.checked_add_days(Days::new(17)).unwrap();
        }
        for y in 2023..=2030 {
            for month in 1..=12 {
                for day in [1, 15, 29, 30] {
                    let from = d(y, 1, 1);
                    assert_eq!(find_lunar(day, month, from, Some(y)), find_lunar_slow(day, month, from, Some(y)));
                }
            }
        }
    }
}
