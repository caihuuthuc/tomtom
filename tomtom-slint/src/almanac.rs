// Cách gọi ngày âm lịch và các nhãn phụ cho giao diện.

use crate::lunar::LunarDate;

pub fn lunar_month_name(month: u32) -> String {
    match month {
        1 => "Giêng".into(),
        12 => "Chạp".into(),
        m => m.to_string(),
    }
}

/// "Mùng 5 tháng 11", "Rằm tháng Giêng", "23 tháng Chạp"
pub fn lunar_full(lunar: &LunarDate) -> String {
    let day = match lunar.day {
        d @ 1..=10 => format!("Mùng {d}"),
        15 => "Rằm".into(),
        d => d.to_string(),
    };
    let leap = if lunar.leap { " nhuận" } else { "" };
    format!("{day} tháng {}{leap}", lunar_month_name(lunar.month))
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
        assert_eq!(lunar_full(&l), "Mùng 1 tháng Giêng");
        assert_eq!(lunar_tag(&l), "Tết Nguyên Đán");
    }

    #[test]
    fn leap_month_name() {
        // 25/7/2025 là mùng 1 tháng 6 nhuận năm Ất Tỵ
        let l = convert_solar_to_lunar(25, 7, 2025).unwrap();
        assert!(l.leap);
        assert_eq!(lunar_full(&l), "Mùng 1 tháng 6 nhuận");
        assert_eq!(lunar_tag(&l), "Ngày Sóc • Đầu tháng");
    }
}
