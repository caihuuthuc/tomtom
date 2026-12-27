
use chrono::NaiveDate;
use serde::Serialize;

const TIME_ZONE: f64 = 7.0;
const PI: f64 = std::f64::consts::PI;
const SYNODIC_MONTH: f64 = 29.530588853;
const NEW_MOON_PERIOD: f64 = 29.53058868;

const THIEN_CAN: [&str; 10] = [
    "Giáp", "Ất", "Bính", "Đinh", "Mậu",
    "Kỷ", "Canh", "Tân", "Nhâm", "Quý",
];

const DIA_CHI: [&str; 12] = [
    "Tý", "Sửu", "Dần", "Mão",
    "Thìn", "Tỵ", "Ngọ", "Mùi",
    "Thân", "Dậu", "Tuất", "Hợi",
];

#[derive(Debug, Clone, Serialize)]
pub struct LunarDate {
    pub day: u32,
    pub month: u32,
    pub year: i32,
    pub leap: bool,
    pub year_can_chi: String, // Can Chi
}

#[derive(Debug, Clone, Serialize)]
pub struct LunarError {
    pub message: String,
}

// Julian Day Number
fn jd_from_date(day: i32, month: i32, year: i32) -> i32 {
    let a = (14 - month) / 12;
    let y = year + 4800 - a;
    let m = month + 12 * a - 3;

    let jd = day
        + (153 * m + 2) / 5
        + 365 * y
        + y / 4
        - y / 100
        + y / 400
        - 32045;

    if jd < 2299161 {
        day + (153 * m + 2) / 5
            + 365 * y + y / 4 - 32083
    } else {
        jd
    }
}

// Tính thời điểm Sóc thứ k
fn new_moon(k: i32) -> f64 {
    let t = k as f64 / 1236.85;
    let t2 = t * t;
    let t3 = t2 * t;
    let dr = PI / 180.0;

    let mut jd = 2415020.75933
        + NEW_MOON_PERIOD * k as f64
        + 0.0001178 * t2
        - 0.000000155 * t3;

    jd += 0.00033
        * (dr * (166.56 + 132.87 * t - 0.009173 * t2)).sin();

    let m = 359.2242
        + 29.10535608 * k as f64
        - 0.0000333 * t2
        - 0.00000347 * t3;

    let mp = 306.0253
        + 385.81691806 * k as f64
        + 0.0107306 * t2
        + 0.00001236 * t3;

    let f = 21.2964
        + 390.67050646 * k as f64
        - 0.0016528 * t2
        - 0.00000239 * t3;

    let c1 =
        (0.1734 - 0.000393 * t) * (dr * m).sin()
        + 0.0021 * (2.0 * dr * m).sin()
        - 0.4068 * (dr * mp).sin()
        + 0.0161 * (2.0 * dr * mp).sin()
        - 0.0004 * (3.0 * dr * mp).sin()
        + 0.0104 * (2.0 * dr * f).sin()
        - 0.0051 * (dr * (m + mp)).sin()
        - 0.0074 * (dr * (m - mp)).sin()
        + 0.0004 * (dr * (2.0 * f + m)).sin()
        - 0.0004 * (dr * (2.0 * f - m)).sin()
        - 0.0006 * (dr * (2.0 * f + mp)).sin()
        + 0.0010 * (dr * (2.0 * f - mp)).sin()
        + 0.0005 * (dr * (2.0 * mp + m)).sin();

    let delta_t = if t < -11.0 {
        0.001
            + 0.000839 * t
            + 0.0002261 * t2
            - 0.00000845 * t3
            - 0.000000081 * t * t3
    } else {
        -0.000278 + 0.000265 * t + 0.000262 * t2
    };

    jd + c1 - delta_t
}

// Ngày dân sự UTC+7 chứa thời điểm Sóc
fn get_new_moon_day(k: i32) -> i32 {
    (new_moon(k) + 0.5 + TIME_ZONE / 24.0).floor() as i32
}

// Kinh độ Mặt Trời, chia thành 12 cung
fn sun_longitude(jdn: i32) -> i32 {
    let t = (
        jdn as f64 - 2451545.5 - TIME_ZONE / 24.0
    ) / 36525.0;

    let t2 = t * t;
    let dr = PI / 180.0;

    let m = 357.52910
        + 35999.05030 * t
        - 0.0001559 * t2
        - 0.00000048 * t * t2;

    let l0 = 280.46645
        + 36000.76983 * t
        + 0.0003032 * t2;

    let mut dl = (1.914600 - 0.004817 * t
        - 0.000014 * t2) * (dr * m).sin();

    dl += (0.019993 - 0.000101 * t)
        * (2.0 * dr * m).sin();

    dl += 0.000290 * (3.0 * dr * m).sin();

    let mut l = (l0 + dl) * dr;

    l -= 2.0 * PI * (l / (2.0 * PI)).floor();

    (l / PI * 6.0).floor() as i32
}

// Tìm ngày bắt đầu tháng 11 âm lịch
fn get_lunar_month_11(year: i32) -> i32 {
    let off = jd_from_date(31, 12, year) - 2415021;

    let k = (off as f64 / SYNODIC_MONTH).floor() as i32;

    let mut nm = get_new_moon_day(k);

    if sun_longitude(nm) >= 9 {
        nm = get_new_moon_day(k - 1);
    }

    nm
}

// Xác định vị trí tháng nhuận
fn get_leap_month_offset(a11: i32) -> i32 {
    let k = (
        (a11 as f64 - 2415021.076998695)
        / SYNODIC_MONTH + 0.5
    ).floor() as i32;

    let mut last = -1;
    let mut i = 1;

    loop {
        let arc = sun_longitude(
            get_new_moon_day(k + i)
        );

        if arc == last || i >= 14 {
            break;
        }

        last = arc;
        i += 1;
    }

    i - 1
}

pub fn get_year_can_chi(year: i32) -> String {
    let can = (year + 6).rem_euclid(10) as usize;
    let chi = (year + 8).rem_euclid(12) as usize;

    format!("{} {}", THIEN_CAN[can], DIA_CHI[chi])
}

// Chuyển dương lịch sang âm lịch Việt Nam
pub fn convert_solar_to_lunar(
    day: u32,
    month: u32,
    year: i32,
) -> Result<LunarDate, LunarError> {

    // Giới hạn phạm vi kiểm thử và sử dụng
    if !(1900..=2100).contains(&year) {
        return Err(LunarError {
            message: "Chỉ hỗ trợ năm 1900 đến 2100".into(),
        });
    }

    // Kiểm tra ngày dương lịch hợp lệ
    if NaiveDate::from_ymd_opt(
        year,
        month,
        day
    ).is_none() {
        return Err(LunarError {
            message: "Ngày dương lịch không hợp lệ".into(),
        });
    }

    let day_number = jd_from_date(
        day as i32,
        month as i32,
        year,
    );

    let k = (
        (day_number as f64 - 2415021.076998695)
        / SYNODIC_MONTH
    ).floor() as i32;

    let mut month_start = get_new_moon_day(k + 1);

    if month_start > day_number {
        month_start = get_new_moon_day(k);
    }

    // Sóc sát nửa đêm thì k lệch hai tháng: lùi thêm một lần
    if month_start > day_number {
        month_start = get_new_moon_day(k - 1);
    }

    let mut a11 = get_lunar_month_11(year);
    let mut b11 = a11;

    let mut lunar_year;

    if a11 >= month_start {
        lunar_year = year;
        a11 = get_lunar_month_11(year - 1);
    } else {
        lunar_year = year + 1;
        b11 = get_lunar_month_11(year + 1);
    }

    let lunar_day = day_number - month_start + 1;

    let diff = (
        (month_start - a11) as f64 / 29.0
    ).floor() as i32;

    let mut lunar_month = diff + 11;
    let mut lunar_leap = false;

    if b11 - a11 > 365 {
        let leap_diff = get_leap_month_offset(a11);

        if diff >= leap_diff {
            lunar_month = diff + 10;

            if diff == leap_diff {
                lunar_leap = true;
            }
        }
    }

    if lunar_month > 12 {
        lunar_month -= 12;
    }

    if lunar_month >= 11 && diff < 4 {
        lunar_year -= 1;
    }

    Ok(LunarDate {
        day: lunar_day as u32,
        month: lunar_month as u32,
        year: lunar_year,
        leap: lunar_leap,

        year_can_chi: get_year_can_chi(lunar_year),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // ==========================================
    // 1. KIỂM TRA NGÀY MÙNG 1 TẾT
    // ==========================================

    #[test]
    fn test_lunar_new_year_2024() {
        let lunar = convert_solar_to_lunar(10, 2, 2024).unwrap();

        assert_eq!(lunar.day, 1);
        assert_eq!(lunar.month, 1);
        assert_eq!(lunar.year, 2024);
        assert_eq!(lunar.leap, false);
        assert_eq!(lunar.year_can_chi, "Giáp Thìn");
    }

    #[test]
    fn test_lunar_new_year_2025() {
        let lunar = convert_solar_to_lunar(29, 1, 2025).unwrap();

        assert_eq!(lunar.day, 1);
        assert_eq!(lunar.month, 1);
        assert_eq!(lunar.year, 2025);
        assert_eq!(lunar.leap, false);
        assert_eq!(lunar.year_can_chi, "Ất Tỵ");
    }

    // ==========================================
    // 2. KIỂM TRA THÁNG NHUẬN
    // ==========================================

    #[test]
    fn test_leap_month_2023() {
        // 22/03/2023 là mùng 1 tháng 2 nhuận
        let lunar = convert_solar_to_lunar(22, 3, 2023).unwrap();

        assert_eq!(lunar.day, 1);
        assert_eq!(lunar.month, 2);
        assert_eq!(lunar.year, 2023);
        assert_eq!(lunar.leap, true);
        assert_eq!(lunar.year_can_chi, "Quý Mão");
    }

    #[test]
    fn test_after_leap_month_2023() {
        // 20/04/2023 là mùng 1 tháng 3 âm lịch
        let lunar = convert_solar_to_lunar(20, 4, 2023).unwrap();

        assert_eq!(lunar.day, 1);
        assert_eq!(lunar.month, 3);
        assert_eq!(lunar.year, 2023);
        assert_eq!(lunar.leap, false);
    }

    // ==========================================
    // 3. KIỂM TRA NGÀY THƯỜNG
    // ==========================================

    #[test]
    fn test_normal_lunar_date() {
        // 11/02/2024 là mùng 2 tháng Giêng
        let lunar = convert_solar_to_lunar(11, 2, 2024).unwrap();

        assert_eq!(lunar.day, 2);
        assert_eq!(lunar.month, 1);
        assert_eq!(lunar.year, 2024);
    }

    // ==========================================
    // 4. KIỂM TRA CAN CHI NĂM
    // ==========================================

    #[test]
    fn test_year_can_chi() {
        assert_eq!(get_year_can_chi(2024), "Giáp Thìn");
        assert_eq!(get_year_can_chi(2025), "Ất Tỵ");
        assert_eq!(get_year_can_chi(2026), "Bính Ngọ");
        assert_eq!(get_year_can_chi(2027), "Đinh Mùi");
        assert_eq!(get_year_can_chi(2028), "Mậu Thân");
    }

    #[test]
    fn test_leap_month_2025() {
        // 24/07/2025: 30/6 âm lịch thường
        let normal = convert_solar_to_lunar(24, 7, 2025).unwrap();

        assert_eq!(normal.month, 6);
        assert_eq!(normal.leap, false);

        // 25/06/2025: mùng 1 tháng 6 nhuận
        let leap = convert_solar_to_lunar(25, 7, 2025).unwrap();

        assert_eq!(leap.day, 1);
        assert_eq!(leap.month, 6);
        assert_eq!(leap.leap, true);
    }

    // ==========================================
    // 5. KIỂM TRA NGÀY KHÔNG HỢP LỆ
    // ==========================================

    #[test]
    fn test_invalid_february_date() {
        let result = convert_solar_to_lunar(31, 2, 2025);

        assert!(result.is_err());
    }

    #[test]
    fn test_invalid_month() {
        let result = convert_solar_to_lunar(10, 13, 2025);

        assert!(result.is_err());
    }

    #[test]
    fn test_invalid_day() {
        let result = convert_solar_to_lunar(0, 1, 2025);

        assert!(result.is_err());
    }

    // ==========================================
    // 6. RANH GIỚI THÁNG, NĂM
    // ==========================================

    fn lunar(day: u32, month: u32, year: i32) -> (u32, u32, i32, bool) {
        let l = convert_solar_to_lunar(day, month, year).unwrap();
        (l.day, l.month, l.year, l.leap)
    }

    #[test]
    fn test_last_day_before_month_start() {
        // Sóc sát nửa đêm: ngày cuối tháng từng ra "ngày 0"
        assert_eq!(lunar(7, 5, 2054), (30, 3, 2054, false));
        assert_eq!(lunar(8, 5, 2054), (1, 4, 2054, false));
        assert_eq!(lunar(9, 4, 2062), (30, 2, 2062, false));
        assert_eq!(lunar(10, 4, 2062), (1, 3, 2062, false));
    }

    #[test]
    fn test_new_year_eve_and_can_chi() {
        // Giao thừa và mùng 1: đổi năm âm và Can Chi
        for (eve, eve_lunar, eve_can_chi, tet, can_chi) in [
            ((9, 2, 2024), (30, 12, 2023, false), "Quý Mão", (10, 2, 2024), "Giáp Thìn"),
            ((28, 1, 2025), (29, 12, 2024, false), "Giáp Thìn", (29, 1, 2025), "Ất Tỵ"),
            ((16, 2, 2026), (29, 12, 2025, false), "Ất Tỵ", (17, 2, 2026), "Bính Ngọ"),
        ] {
            assert_eq!(lunar(eve.0, eve.1, eve.2), eve_lunar);
            assert_eq!(convert_solar_to_lunar(eve.0, eve.1, eve.2).unwrap().year_can_chi, eve_can_chi);
            assert_eq!(lunar(tet.0, tet.1, tet.2), (1, 1, tet.2, false));
            assert_eq!(convert_solar_to_lunar(tet.0, tet.1, tet.2).unwrap().year_can_chi, can_chi);
        }
    }

    #[test]
    fn test_leap_month_positions() {
        assert_eq!(lunar(23, 5, 2020), (1, 4, 2020, true));
        assert_eq!(lunar(23, 7, 2017), (1, 6, 2017, true));
        assert_eq!(lunar(24, 10, 2014), (1, 9, 2014, true));
        assert_eq!(lunar(22, 12, 2033), (1, 11, 2033, true));
    }
}