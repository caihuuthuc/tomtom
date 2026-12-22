// Đọc và kiểm tra cấu hình (tham số dòng lệnh + biến môi trường / .env).
// Giá trị sai thì báo đủ mọi lỗi một lần rồi dừng, không lặng lẽ dùng giá trị mặc định.

use std::path::PathBuf;
use std::time::Duration;

#[derive(Debug)]
pub struct Config {
    pub demo: bool,
    /// Dữ liệu mẫu không có sự kiện hôm nay (kéo theo `demo`).
    pub demo_upcoming: bool,
    pub snapshot: Option<PathBuf>,
    pub bench: bool,
    pub api_url: Option<String>,
    pub device_token: Option<String>,
    pub poll: Duration,
    pub slide_interval: Duration,
    pub fade: Duration,
    pub cache_dir: PathBuf,
    pub fullscreen: bool,
    pub heritage: bool,
    pub photo_contain: bool,
}

/// Nguồn biến môi trường (thay được trong test).
pub trait Env {
    fn get(&self, key: &str) -> Option<String>;
}

pub struct ProcessEnv;
impl Env for ProcessEnv {
    fn get(&self, key: &str) -> Option<String> {
        std::env::var(key).ok()
    }
}

struct Checker<'a> {
    env: &'a dyn Env,
    errors: Vec<String>,
}

impl Checker<'_> {
    /// Giá trị đã bỏ khoảng trắng hai đầu; rỗng coi như không đặt.
    fn str(&self, key: &str) -> Option<String> {
        self.env.get(key).map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
    }

    fn number(&mut self, key: &str, default: u64, min: u64, max: u64, unit: &str) -> u64 {
        let Some(v) = self.str(key) else { return default };
        match v.parse::<u64>() {
            Ok(n) if (min..=max).contains(&n) => n,
            _ => {
                self.errors.push(format!("{key}={v:?}: phải là số nguyên từ {min} đến {max} {unit}"));
                default
            }
        }
    }

    fn choice(&mut self, key: &str, allowed: &[&str], default: &str) -> String {
        let Some(v) = self.str(key) else { return default.to_string() };
        let lower = v.to_ascii_lowercase();
        if allowed.contains(&lower.as_str()) {
            lower
        } else {
            self.errors.push(format!("{key}={v:?}: chỉ nhận {}", allowed.join(" | ")));
            default.to_string()
        }
    }
}

/// Địa chỉ Worker: http(s), có tên máy, không kèm tài khoản/mật khẩu, query hay #.
/// Chỉ cho http với máy local: khoá thiết bị đi kèm mọi request nên phải mã hoá khi qua mạng.
pub fn check_api_url(raw: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(raw).map_err(|e| format!("không phải địa chỉ hợp lệ ({e})"))?;
    let host = url.host_str().unwrap_or_default();
    if host.is_empty() {
        return Err("thiếu tên máy".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("không được chứa tài khoản/mật khẩu".into());
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err("không được có ?query hay #".into());
    }
    let local = matches!(host, "localhost" | "127.0.0.1" | "[::1]") || host.ends_with(".localhost");
    match url.scheme() {
        "https" => {}
        "http" if local => {}
        "http" => return Err("phải dùng https:// (http:// chỉ dùng cho máy local)".into()),
        s => return Err(format!("giao thức {s}:// không được hỗ trợ")),
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

/// Khoá thiết bị: 16–512 ký tự in được, không có khoảng trắng (đi trong header HTTP).
pub fn check_token(t: &str) -> Result<(), String> {
    if !(16..=512).contains(&t.len()) {
        return Err("phải dài 16–512 ký tự".into());
    }
    if !t.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("chỉ được chứa chữ, số và ký hiệu ASCII, không có khoảng trắng".into());
    }
    Ok(())
}

impl Config {
    pub fn load() -> Result<Self, Vec<String>> {
        Self::from(std::env::args().skip(1).collect(), &ProcessEnv)
    }

    pub fn from(args: Vec<String>, env: &dyn Env) -> Result<Self, Vec<String>> {
        let mut c = Checker { env, errors: Vec::new() };

        // Tham số dòng lệnh
        let (mut demo, mut demo_upcoming, mut bench, mut snapshot) = (false, false, false, None);
        let mut it = args.into_iter();
        while let Some(a) = it.next() {
            match a.as_str() {
                "--demo" => demo = true,
                "--demo-upcoming" => (demo, demo_upcoming) = (true, true),
                "--bench" => bench = true,
                "--snapshot" => match it.next() {
                    Some(p) if !p.starts_with("--") && !p.trim().is_empty() => snapshot = Some(PathBuf::from(p)),
                    _ => c.errors.push("--snapshot cần đường dẫn file PNG, ví dụ --snapshot shot.png".into()),
                },
                other => c.errors.push(format!("tham số không hiểu: {other:?} (dùng --demo, --demo-upcoming, --snapshot <file.png>, --bench)")),
            }
        }
        if bench && snapshot.is_none() {
            c.errors.push("--bench chỉ dùng kèm --snapshot".into());
        }

        // Máy chủ
        let api_url = c.str("TOMTOM_API_URL").and_then(|u| match check_api_url(&u) {
            Ok(u) => Some(u),
            Err(e) => {
                c.errors.push(format!("TOMTOM_API_URL: {e}"));
                None
            }
        });
        let device_token = c.str("TOMTOM_DEVICE_TOKEN").and_then(|t| match check_token(&t) {
            Ok(()) => Some(t),
            Err(e) => {
                c.errors.push(format!("TOMTOM_DEVICE_TOKEN: {e}"));
                None
            }
        });
        if !demo && (c.str("TOMTOM_API_URL").is_some() != c.str("TOMTOM_DEVICE_TOKEN").is_some()) {
            c.errors.push("cần đặt cả TOMTOM_API_URL và TOMTOM_DEVICE_TOKEN".into());
        }

        // Thời gian
        let poll = c.number("TOMTOM_POLL_SECONDS", 30, 5, 3600, "giây");
        let slide = c.number("TOMTOM_SLIDE_SECONDS", 15, 1, 3600, "giây");
        let fade = c.number("TOMTOM_FADE_MS", 1500, 0, 10_000, "mili giây");

        // Giao diện
        let fullscreen = c.choice("TOMTOM_FULLSCREEN", &["0", "1"], "0") == "1";
        let heritage = c.choice("TOMTOM_THEME", &["warm", "heritage"], "warm") == "heritage";
        let photo_contain = c.choice("TOMTOM_PHOTO_FIT", &["cover", "contain"], "cover") == "contain";

        // Thư mục cache: phải là đường dẫn tuyệt đối (app tự xoá ảnh cũ trong đó)
        let cache_dir = match c.str("TOMTOM_CACHE_DIR") {
            Some(p) => {
                let p = PathBuf::from(p);
                if !p.is_absolute() {
                    c.errors.push(format!("TOMTOM_CACHE_DIR={:?}: phải là đường dẫn tuyệt đối", p.display().to_string()));
                }
                p
            }
            None => dirs::cache_dir()
                .map(|d| d.join("tomtom").join("photos"))
                .unwrap_or_else(|| PathBuf::from("photos-cache")),
        };

        if !c.errors.is_empty() {
            return Err(c.errors);
        }
        Ok(Self {
            demo,
            demo_upcoming,
            snapshot,
            bench,
            api_url,
            device_token,
            poll: Duration::from_secs(poll),
            slide_interval: Duration::from_secs(slide),
            fade: Duration::from_millis(fade),
            cache_dir,
            fullscreen,
            heritage,
            photo_contain,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    struct MapEnv(HashMap<&'static str, &'static str>);
    impl Env for MapEnv {
        fn get(&self, key: &str) -> Option<String> {
            self.0.get(key).map(|s| s.to_string())
        }
    }

    fn load(args: &[&str], vars: &[(&'static str, &'static str)]) -> Result<Config, Vec<String>> {
        Config::from(args.iter().map(|s| s.to_string()).collect(), &MapEnv(vars.iter().copied().collect()))
    }

    const TOKEN: &str = "abcdefghijklmnopqrstuvwxyz012345";

    #[test]
    fn valid_config() {
        let c = load(&[], &[("TOMTOM_API_URL", "https://lich.example.com/"), ("TOMTOM_DEVICE_TOKEN", TOKEN)]).unwrap();
        assert_eq!(c.api_url.as_deref(), Some("https://lich.example.com"));
        assert_eq!(c.poll, Duration::from_secs(30));
        assert!(load(&[], &[("TOMTOM_API_URL", "http://127.0.0.1:8787"), ("TOMTOM_DEVICE_TOKEN", TOKEN)]).is_ok());
        assert!(load(&["--demo", "--snapshot", "a.png", "--bench"], &[]).is_ok());
        let c = load(&["--demo-upcoming"], &[]).unwrap();
        assert!(c.demo && c.demo_upcoming);
    }

    #[test]
    fn rejects_bad_url() {
        for url in ["lich.example.com", "http://lich.example.com", "ftp://x.com", "https://u:p@x.com", "https://x.com/?a=1"] {
            assert!(check_api_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn rejects_bad_token() {
        assert!(check_token("short").is_err());
        assert!(check_token("has space in the middle of token").is_err());
        assert!(check_token("mã-có-dấu-tiếng-việt-dài-đủ").is_err());
        assert!(check_token(TOKEN).is_ok());
    }

    #[test]
    fn reports_every_error() {
        let errs = load(
            &["--foo", "--snapshot"],
            &[
                ("TOMTOM_POLL_SECONDS", "2"),
                ("TOMTOM_SLIDE_SECONDS", "abc"),
                ("TOMTOM_FADE_MS", "-1"),
                ("TOMTOM_THEME", "dark"),
                ("TOMTOM_PHOTO_FIT", "fill"),
                ("TOMTOM_FULLSCREEN", "yes"),
                ("TOMTOM_CACHE_DIR", "relative/dir"),
                ("TOMTOM_API_URL", "https://x.com"),
            ],
        )
        .unwrap_err();
        // --foo, --snapshot thiếu file, thiếu token, 3 số, 3 lựa chọn, cache dir
        assert_eq!(errs.len(), 10, "{errs:#?}");
    }
}
