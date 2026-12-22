// Cách gọi ngày âm lịch và các nhãn phụ cho giao diện.

use crate::lunar::LunarDate;

pub fn lunar_month_name(month: u32) -> String {
    match month {
        1 => "Giêng".into(),
        12 => "Chạp".into(),
        m => m.to_string(),
    }
}

/// "tháng 11", "tháng Giêng", "tháng 6 nhuận"
pub fn lunar_month(lunar: &LunarDate) -> String {
    format!("tháng {}{}", lunar_month_name(lunar.month), if lunar.leap { " nhuận" } else { "" })
}

/// Mùng 1 đến mùng 3 tháng Giêng
pub fn is_tet(lunar: &LunarDate) -> bool {
    !lunar.leap && lunar.month == 1 && lunar.day <= 3
}

/// Ghi chú cho những ngày âm lịch đặc biệt; rỗng nếu không có.
pub fn lunar_tag(lunar: &LunarDate) -> &'static str {
    if lunar.leap {
        return match lunar.day {
            1 => "Ngày Sóc • Đầu tháng",
            15 => "Ngày Vọng • Trăng tròn",
            _ => "",
        };
    }
    match (lunar.month, lunar.day) {
        (1, 1..=3) => "Tết Nguyên Đán",
        (1, 15) => "Rằm tháng Giêng",
        (3, 10) => "Giỗ Tổ Hùng Vương",
        (5, 5) => "Tết Đoan Ngọ",
        (7, 15) => "Rằm tháng Bảy • Vu Lan",
        (8, 15) => "Tết Trung Thu",
        (12, 23) => "Ông Công Ông Táo",
        (_, 1) => "Ngày Sóc • Đầu tháng",
        (_, 15) => "Ngày Vọng • Trăng tròn",
        _ => "",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lunar::convert_solar_to_lunar;

    #[test]
    fn lunar_names() {
        let l = convert_solar_to_lunar(10, 2, 2024).unwrap();
        assert_eq!(lunar_month(&l), "tháng Giêng");
        assert_eq!(lunar_tag(&l), "Tết Nguyên Đán");
        assert!(is_tet(&l));
        assert!(is_tet(&convert_solar_to_lunar(12, 2, 2024).unwrap()));
        assert!(!is_tet(&convert_solar_to_lunar(13, 2, 2024).unwrap()));
    }

    #[test]
    fn leap_month_name() {
        // 25/7/2025 là mùng 1 tháng 6 nhuận năm Ất Tỵ
        let l = convert_solar_to_lunar(25, 7, 2025).unwrap();
        assert!(l.leap);
        assert_eq!(lunar_month(&l), "tháng 6 nhuận");
        assert_eq!(lunar_tag(&l), "Ngày Sóc • Đầu tháng");
    }
}
