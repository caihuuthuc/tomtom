# tomtom

**English** | [Tiếng Việt](README-vi.md)

A smart wall calendar for the family, built for the Raspberry Pi Zero 2 W. The screen shows the time, the solar date,
the Vietnamese lunar date, upcoming events and a photo slideshow. You manage events and photos from your phone
through a private website.

![The calendar screen with sample data](docs/img/screen.png)

The interface and the detailed documentation are in Vietnamese.

## Features

- **Two calendars:** events can follow the solar or the lunar calendar (death anniversaries, lunar birthdays), once or every year.
- **Countdown:** the next event is shown large with the number of days left. Events in the coming month are listed below it.
- **"Mới" (new) label:** marks events added today or yesterday.
- **Vietnamese calendar customs:** the solar date is red on Sundays and the lunar date is red on the three days of Tết. Special lunar days, such as the Mid-Autumn Festival, get a label.
- **Photo slideshow:** the clock sits on a clear glass panel at the bottom of the photo.
- **Works through network outages:** the screen keeps showing the events and photos it already has, then reconnects by itself.

## Screenshots

All screenshots use sample data.

| Sunday | First day of Tết | `heritage` theme |
|---|---|---|
| ![Calendar screen on a Sunday, with a red solar date](docs/img/screen-sunday.png) | ![Calendar screen on the first day of Tết, with a red lunar date](docs/img/screen-tet.png) | ![Calendar screen in the heritage theme](docs/img/screen-heritage.png) |

The admin website on a phone:

| Events | Photos |
|---|---|
| ![Admin website: add an event and see the upcoming ones](docs/img/admin-events.png) | ![Admin website: upload photos and turn them on or off](docs/img/admin-photos.png) |

## How it works

```
 Phone / computer ──► Cloudflare Access ──► Worker (tomtom-cloud) ──► D1 + R2
                                                ▲
 Raspberry Pi (tomtom-slint) ── every 30 s ─────┘
```

| Folder | Contents |
|---|---|
| [tomtom-slint/](tomtom-slint/README.md) | The screen app, written in Rust with Slint. It draws straight to the display with the GPU and needs no browser or desktop environment. |
| [tomtom-cloud/](tomtom-cloud/README.md) | The admin website and the API, on Cloudflare Workers. Events are stored in D1 and photos in R2. |

When you change something on the admin website, the screen follows within about half a minute.

## Run it on your computer

### Only the screen, with sample data

You need a recent stable version of Rust. No network or Cloudflare account is required.

```powershell
cd tomtom-slint
cargo run -- --demo
```

Use `--demo-upcoming` to see a next event that is 3 days away.

### The whole system

You also need Node.js 20 or later.

1. Create `tomtom-cloud/.dev.vars`. The device token can be any string of at least 16 characters without spaces:

   ```
   DEV_SKIP_ACCESS=1
   DEVICE_TOKEN=<test token>
   ```

2. Start the Worker, then open the admin website at <http://127.0.0.1:8787>:

   ```powershell
   cd tomtom-cloud
   npm install
   npm run db:init:local
   npm run dev
   ```

3. Create `tomtom-slint/.env` with the same token:

   ```
   TOMTOM_API_URL=http://127.0.0.1:8787
   TOMTOM_DEVICE_TOKEN=<test token>
   ```

4. Start the screen in another terminal:

   ```powershell
   cd tomtom-slint
   cargo run
   ```

### Run the tests

```powershell
cd tomtom-cloud; npm test
cd tomtom-slint; cargo test
```

Each line starts from the repository root.

## Install it for real

1. **Server:** create the D1 database, the R2 bucket, the device token and the Cloudflare Access rules, then deploy the Worker.
   You need a domain whose DNS is on Cloudflare. See [tomtom-cloud/README.md](tomtom-cloud/README.md).
2. **Screen:** cross-compile for arm64, copy the app to the Pi and enable the systemd service.
   See [tomtom-slint/README.md](tomtom-slint/README.md).

Never commit `.env` or `.dev.vars`: they contain the device token.

## Documentation

These are HTML pages in Vietnamese. Download them and open them in a browser:

- [tomtom-slint/doc/index.html](tomtom-slint/doc/index.html): architecture, configuration, photos and cache, interface, source code, installing on the Pi.
- [tomtom-cloud/doc/index.html](tomtom-cloud/doc/index.html): architecture, data, API, security, lunar calendar, source code.
- [docs/lap-lai-va-am-lich.html](docs/lap-lai-va-am-lich.html): repeating events and the lunar calendar.
- [GLOSSARY.md](GLOSSARY.md): the terms used in this project.

## Roadmap

### First version: Raspberry Pi Zero 2 W, photos only

- [x] Draw with the GPU (OpenGL ES 2.0, Slint's femtovg renderer).
- [ ] Measure on the real device and compare GPU with CPU (see "Renderer" in [tomtom-slint/README.md](tomtom-slint/README.md)). Then run it for several days and watch RAM, CPU and temperature.
- [ ] If the GPU is not smooth enough, set `TOMTOM_FADE_MS=0` to turn off the photo fade.

### Next version: Raspberry Pi 4, with video

The Pi 4 (2 GB is enough) decodes H.264 and HEVC (iPhone video) in hardware.

- [ ] **Hardware:** 5V 3A USB-C power supply, micro-HDMI cable, fanless aluminium case.
- [ ] **Build:** still aarch64 with `--features kiosk` and the same `tomtom.service`; test it on a Pi 4.
- [ ] **Prototype, to do first:** play one H.264 file and one HEVC file in the photo panel and measure frame rate, CPU, RAM and temperature.
  Check whether GStreamer on Raspberry Pi OS can use the hardware HEVC decoder; if not, try Raspberry Pi's build of FFmpeg.
- [ ] **Interface:** check the whole interface and its animations again on the Pi 4.
- [ ] **Server:**
  - accept MP4 and MOV (H.264 or HEVC) without converting them; check the real file type, a length of at most 60 seconds and a size of at most 100 MB;
  - store the type and duration in D1 (new columns in `photos` or a new `media` table) and the files in R2;
  - let the browser use the first frame as the thumbnail;
  - return the type and duration from `/api/state`;
  - limit the total size (R2 has 10 GB free, shared with photos).
- [ ] **Screen:**
  - decode in hardware and scale to the 778×1048 photo panel;
  - play each video to the end before moving on, ignoring `TOMTOM_SLIDE_SECONDS`, without sound for now;
  - cache videos on the SD card with a size limit and delete old ones when it is full;
  - skip broken videos and go on to the next item.
- [ ] **Documentation:** update the docs of both projects.

Still open: whether to play sound, the maximum length, and the total size limit for videos.
