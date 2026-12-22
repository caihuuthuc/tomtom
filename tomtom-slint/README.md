# tomtom-slint: smart calendar for the Raspberry Pi Zero 2 W

**English** | [Tiếng Việt](README-vi.md)

The screen app, written in Rust with Slint (it used to be a Tauri/WebView app). It draws straight to the display
through DRM/KMS with the GPU (OpenGL ES 2.0) and needs no X11, Wayland or browser.
The layout follows a Vietnamese tear-off calendar: photo and clock on the left, calendar page and events on the right.

Events and photos come from the Cloudflare Worker in [`../tomtom-cloud`](../tomtom-cloud/README.md).
The Pi asks the Worker for changes every 30 seconds, so an edit on the admin website shows up within about half a minute.

Detailed documentation (HTML, in Vietnamese): [doc/index.html](doc/index.html).

![The calendar screen with sample data](../docs/img/screen.png)

## Run it on a PC

```powershell
cargo run -- --demo                        # sample data, no network needed
cargo run -- --demo-upcoming               # like --demo, but the next event is 3 days away
cargo run                                  # uses TOMTOM_API_URL / TOMTOM_DEVICE_TOKEN from .env
cargo run -- --demo --snapshot shot.png    # draws one 1920x1080 frame to a PNG file
```

## Configuration (.env or environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `TOMTOM_API_URL` | (required) | Address of the Worker, for example `https://lich.example.com` |
| `TOMTOM_DEVICE_TOKEN` | (required) | Device token, the same as the Worker's `DEVICE_TOKEN` |
| `TOMTOM_POLL_SECONDS` | `30` | How often to ask the Worker for changes (minimum 5) |
| `TOMTOM_THEME` | `warm` | `warm` (green) or `heritage` (indigo on cream). The solar date is red on Sundays and the lunar date is red on the three days of Tết |
| `TOMTOM_PHOTO_FIT` | `cover` | `cover` fills the panel and crops the photo, `contain` shows the whole photo |
| `TOMTOM_SLIDE_SECONDS` | `15` | How long each photo stays |
| `TOMTOM_FADE_MS` | `1500` | Length of the fade between photos; `0` switches at once (lowest CPU use) |
| `TOMTOM_CACHE_DIR` | `~/.cache/tomtom/photos` | Folder for the downscaled photo cache |
| `TOMTOM_FULLSCREEN` | | `1` = full screen (desktop mode only) |

The app does not exit when the network is down: it keeps showing the events and photos it has, displays a notice in the corner
of the photo and retries by itself. At midnight the number of days left is recalculated even without a network.
Photos that are turned off or deleted on the admin website are removed from the cache.

## Raspberry Pi Zero 2 W

Hardware: Pi Zero 2 W (512 MB RAM), 5V 2.5A micro-USB power supply, mini-HDMI cable to a 1920×1080 display.
The original Pi Zero and Zero W do not work (32-bit chip).

### Renderer

The app draws with the GPU by default. If the GPU cannot be initialised, Slint falls back to drawing with the CPU.
The line `Using FemtoVG OpenGL renderer` in the log means the GPU is in use. This has not been measured on a real Pi yet; to compare the two:

```bash
export SLINT_DEBUG_PERFORMANCE=refresh_lazy,console             # prints the frame rate
SLINT_BACKEND=linuxkms-femtovg  ./tomtom-slint --demo           # GPU
SLINT_BACKEND=linuxkms-software ./tomtom-slint --demo           # CPU
```

When drawing with the CPU on this device, set `TOMTOM_FADE_MS=0`: the fade is too heavy.

### 1. Prepare the Pi (Raspberry Pi OS Lite 64-bit)

```bash
sudo apt install libgbm1 libegl1 libgles2 libgl1-mesa-dri   # OpenGL drivers
```

The fonts (Be Vietnam Pro, Noto Serif) are embedded in the app from `ui/fonts/`, so you do not need to install them.

### 2. Cross-compile (on Linux or WSL with Docker)

Building on the Pi itself works but takes a long time because Slint and its libraries are large, so build on a PC:

```bash
cargo install cross
cross build --release --target aarch64-unknown-linux-gnu --no-default-features --features kiosk
```

`Cross.toml` already installs the arm64 libraries that the linuxkms backend needs.

### 3. Install on the Pi

```bash
ssh pi@<ip> 'mkdir -p /home/pi/tomtom'
scp target/aarch64-unknown-linux-gnu/release/tomtom-slint pi@<ip>:/home/pi/tomtom/
scp .env pi@<ip>:/home/pi/tomtom/          # contains TOMTOM_API_URL and TOMTOM_DEVICE_TOKEN
scp tomtom.service pi@<ip>:/tmp/
ssh pi@<ip> 'sudo mv /tmp/tomtom.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now tomtom'
```

Read the log with `journalctl -u tomtom -f`. To check the interface over SSH without looking at the display, run
`./tomtom-slint --snapshot /tmp/shot.png`.

## Differences from the old Tauri version

- PostgreSQL is gone: the data is in Cloudflare D1 and R2, and the Pi fetches it over HTTPS without opening any port.
- Photos are rotated according to EXIF and downscaled to at most 1340x1040 when they are cached.
  Only 2 photos are kept in RAM at a time.
- AVIF photos are not supported (WebView could read them). JPEG, PNG, WebP, GIF and BMP are.
- "Today" always follows Vietnam time, even when the Pi is set to UTC.
- Lunar months use their traditional names ("tháng Giêng", "tháng Chạp") and special days get a label (`src/almanac.rs`).
- Events can repeat every year and can follow the lunar calendar (death anniversaries, lunar birthdays), see `src/occurrence.rs`.
  An event on lunar day 30 moves to day 29 when the month is short. Leap months are skipped: events count in the regular month.
