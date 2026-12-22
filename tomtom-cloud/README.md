# tomtom-cloud: admin website and API on Cloudflare

**English** | [Tiếng Việt](README-vi.md)

A single Cloudflare Worker does two jobs:

- **Admin website** (`/`): add, edit and delete events; upload, turn on, turn off and delete photos. It works on a phone.
  Cloudflare Access protects it: only the email addresses you allow can sign in.
- **API for the calendar screen** (`/api/*`): the Pi asks for the data version every 30 seconds. When the number changes, it downloads
  the events and photos again. Every request must carry the device token (`DEVICE_TOKEN`).

| Events | Photos |
|---|---|
| ![Admin website: add an event and see the upcoming ones](../docs/img/admin-events.png) | ![Admin website: upload photos and turn them on or off](../docs/img/admin-photos.png) |

The data is in **D1** (tables `events` and `photos`, see [`schema.sql`](schema.sql)) and the photos are in **R2**.

Detailed documentation (HTML, in Vietnamese): [doc/index.html](doc/index.html).

Each event has a solar date or a lunar date and can repeat every year:

| Example | What to enter on the admin website |
|---|---|
| Dad's birthday, 20 December | Solar, 20/12/1962, repeats every year |
| Grandfather's death anniversary, lunar 8/11 | Lunar, day 8 of month 11, repeats every year |
| Year-end party on day 23 of the 12th lunar month (tháng Chạp), this year only | Lunar, day 23 of tháng Chạp, year 2026 |
| Class reunion, 28 December 2026 | Solar, 28/12/2026 |

The screen and the admin website work out the solar date of the next occurrence.
An event on lunar day 30 moves to day 29 in years when that month is short.

How photos are stored in R2:

```
photos/<uuid>/original     the original photo, kept unchanged as an archive
photos/<uuid>/display.jpg  a ~1600px version made by the browser during upload; the Pi downloads this one
photos/<uuid>/thumb.jpg    a thumbnail for the admin website
```

For a family calendar, everything fits in the free plans of Workers, D1, R2 (under 10 GB) and Access.
The only thing you pay for is the domain.

## First-time setup

You need Node.js 20+ and a domain whose DNS is managed on Cloudflare.

```powershell
cd tomtom-cloud
npm install
npx wrangler login
npx wrangler d1 create tomtom              # copy the printed database_id into wrangler.toml
npx wrangler r2 bucket create tomtom-photos
npm run db:init:remote                     # creates the tables in D1
```

In `wrangler.toml`, remove the `#` from the `routes` line and set your subdomain, for example `lich.example.com`.

Create a device token (a long random string) and store it in the Worker. The second command asks for the value; paste it yourself:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
npx wrangler secret put DEVICE_TOKEN
```

Keep this string for the `.env` file on the Pi. Then deploy:

```powershell
npm run deploy
```

## Cloudflare Access (required for the admin website)

Until Access is configured, the Worker rejects everyone, including you. In the Cloudflare dashboard, open **Zero Trust**:

1. **Access → Applications → Add an application → Self-hosted**
   - Domain: `lich.example.com`
   - Policy: *Allow*, rule *Emails*, with your address and your family's.
   - Save it, then open the application and copy the **Application Audience (AUD) Tag**.
2. Add a second application for the Pi's API:
   - Domain `lich.example.com`, path `api`.
   - Policy: *Bypass*, *Everyone*.

   The Pi cannot sign in to Access. The Worker already protects `/api/*` with `DEVICE_TOKEN`.
3. Find your team domain in **Settings → Custom Pages** (it looks like `your-team.cloudflareaccess.com`).

Fill in `wrangler.toml` and run `npm run deploy` again:

```toml
ACCESS_TEAM_DOMAIN = "https://your-team.cloudflareaccess.com"
ACCESS_AUD = "<AUD tag>"
```

The Worker checks the signature of the JWT that Access sends. Anyone who calls the Worker directly, without going through Access, is refused.

## Run it on your computer

Create a `.dev.vars` file (already in `.gitignore`):

```
DEV_SKIP_ACCESS=1
DEVICE_TOKEN=<any test string of at least 16 characters>
```

`DEV_SKIP_ACCESS` only works when the address is `localhost` or `127.0.0.1`. Then start the Worker:

```powershell
npm run db:init:local
npm run dev                    # http://127.0.0.1:8787
```

To make the app on your PC use this Worker, run this in `tomtom-slint`:

```powershell
$env:TOMTOM_API_URL = "http://127.0.0.1:8787"; $env:TOMTOM_DEVICE_TOKEN = "<the string above>"; cargo run
```

Run the tests (D1 and R2 are simulated, real data is not touched):

```powershell
npm test
```

## Backups

- **Events (D1):** D1 has Time Travel, which can restore an earlier point in time. The free plan keeps about 7 days of history.
  Export to a file regularly as well:
  `npx wrangler d1 export tomtom --remote --output backup-events.sql`
- **Photos (R2):** R2 holds the only copy. The cache on the Pi contains downscaled photos and cannot be used to restore them.
  Copy the bucket regularly to your computer or an external drive with [rclone](https://rclone.org/) (`rclone sync`).
  This needs a read-only R2 API token, which you create and keep yourself.

## Current limits

- Each photo can be at most 50 MB. The browser must be able to read the photo to make the version for the Pi, otherwise the photo is rejected
  (for example HEIC in Chrome). In that case, export it as JPEG and upload it again.
- You cannot choose a leap month for a lunar event: events always count in the regular month.
