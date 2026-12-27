// Âm lịch Việt Nam (thuật toán Hồ Ngọc Đức, múi giờ UTC+7), giống src/lunar.rs của tomtom-slint.
// Ngày dạng chuỗi ISO "YYYY-MM-DD".

const TZ = 7;
const SYNODIC_MONTH = 29.530588853;

export interface Lunar { day: number; month: number; year: number; leap: boolean }

function jdFromDate(d: number, m: number, y: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  let jd = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  if (jd < 2299161) jd = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
  return jd;
}

function newMoon(k: number): number {
  const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = Math.PI / 180;
  let jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  const deltat = T < -11
    ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
    : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return jd1 + C1 - deltat;
}

const newMoonDay = (k: number) => Math.floor(newMoon(k) + 0.5 + TZ / 24);

function sunLongitude(jdn: number): number {
  const T = (jdn - 2451545.5 - TZ / 24) / 36525, T2 = T * T, dr = Math.PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L -= Math.PI * 2 * Math.floor(L / (Math.PI * 2));
  return Math.floor((L / Math.PI) * 6);
}

function lunarMonth11(y: number): number {
  const off = jdFromDate(31, 12, y) - 2415021;
  const k = Math.floor(off / SYNODIC_MONTH);
  let nm = newMoonDay(k);
  if (sunLongitude(nm) >= 9) nm = newMoonDay(k - 1);
  return nm;
}

function leapMonthOffset(a11: number): number {
  const k = Math.floor((a11 - 2415021.076998695) / SYNODIC_MONTH + 0.5);
  let last = -1, i = 1, arc = sunLongitude(newMoonDay(k + i));
  do {
    last = arc;
    i++;
    arc = sunLongitude(newMoonDay(k + i));
  } while (arc !== last && i < 14);
  return i - 1;
}

export function solarToLunar(iso: string): Lunar {
  const [y, m, d] = iso.split("-").map(Number);
  const dayNumber = jdFromDate(d, m, y);
  const k = Math.floor((dayNumber - 2415021.076998695) / SYNODIC_MONTH);
  let monthStart = newMoonDay(k + 1);
  if (monthStart > dayNumber) monthStart = newMoonDay(k);
  // Sóc sát nửa đêm thì k lệch hai tháng: lùi thêm một lần
  if (monthStart > dayNumber) monthStart = newMoonDay(k - 1);
  let a11 = lunarMonth11(y), b11 = a11, year: number;
  if (a11 >= monthStart) {
    year = y;
    a11 = lunarMonth11(y - 1);
  } else {
    year = y + 1;
    b11 = lunarMonth11(y + 1);
  }
  const day = dayNumber - monthStart + 1;
  const diff = Math.floor((monthStart - a11) / 29);
  let month = diff + 11, leap = false;
  if (b11 - a11 > 365) {
    const leapDiff = leapMonthOffset(a11);
    if (diff >= leapDiff) {
      month = diff + 10;
      if (diff === leapDiff) leap = true;
    }
  }
  if (month > 12) month -= 12;
  if (month >= 11 && diff < 4) year -= 1;
  return { day, month, year, leap };
}

// ---------------------------------------------------------------- tiện ích ngày

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(iso + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
}

/**
 * Ngày dương đầu tiên từ `from` trở đi có ngày âm `day`/`month` (tháng thường, không nhuận).
 * Tháng thiếu (29 ngày) mà cần ngày 30 thì lấy ngày 29. `lunarYear` (nếu có) giới hạn năm âm.
 */
export function findLunar(day: number, month: number, from: string, lunarYear?: number): string | null {
  // Không dò từng ngày: mỗi vòng đổi một ngày sang âm lịch để biết đang ở tháng âm nào,
  // rồi nhảy thẳng tới tháng cần tìm (một tháng âm ≈ 29,53 ngày). Thường 2–3 vòng là tới.
  let iso = from;
  for (let i = 0; i < 40; i++) {
    const l = solarToLunar(iso);
    if (lunarYear !== undefined && l.year > lunarYear) return null;
    const start = addDays(iso, 1 - l.day); // mùng 1 của tháng âm đang xét
    if (!l.leap && l.month === month && (lunarYear === undefined || l.year === lunarYear)) {
      let target = addDays(start, day - 1);
      // Tháng thiếu không có ngày 30: lấy ngày 29
      if (day === 30 && solarToLunar(target).day !== 30) target = addDays(start, 28);
      if (target >= from) return target;
    }
    // Số tháng âm cần nhảy; đang ở đúng tháng (đã qua, hoặc là tháng nhuận) thì sang năm sau.
    // Có tháng nhuận xen giữa thì sẽ dừng sớm một tháng, vòng sau tự nhảy tiếp.
    const k = (month - l.month + 12) % 12 || 12;
    iso = addDays(start, Math.round(29.53 * k) + 2); // rơi vào khoảng mùng 2–3 của tháng đích
  }
  return null;
}

/** Ngày âm d/m của năm âm `lunarYear`, tính ra dương lịch. */
export function lunarToSolar(day: number, month: number, lunarYear: number): string | null {
  // Năm âm `lunarYear` bắt đầu khoảng cuối tháng 1 – giữa tháng 2 dương lịch cùng năm
  return findLunar(day, month, `${lunarYear}-01-01`, lunarYear);
}

export interface EventDates {
  date: string | null;
  lunar_day: number | null;
  lunar_month: number | null;
  lunar_year: number | null;
  is_recurring: number;
}

/** Lần diễn ra tiếp theo (từ `today` trở đi), hoặc null nếu là sự kiện một lần đã qua. */
export function nextOccurrence(e: EventDates, today: string): string | null {
  if (e.lunar_day && e.lunar_month) {
    if (e.is_recurring) return findLunar(e.lunar_day, e.lunar_month, today);
    const d = e.lunar_year ? lunarToSolar(e.lunar_day, e.lunar_month, e.lunar_year) : null;
    return d && d >= today ? d : null;
  }
  if (!e.date) return null;
  if (e.date >= today) return e.date;
  if (!e.is_recurring) return null;
  // Lặp theo dương lịch; 29/2 vào năm không nhuận thì lấy 28/2
  const [, mm, dd] = e.date.split("-");
  const y = Number(today.slice(0, 4));
  for (const year of [y, y + 1]) {
    let iso = `${year}-${mm}-${dd}`;
    if (new Date(iso + "T00:00:00Z").toISOString().slice(0, 10) !== iso) iso = `${year}-${mm}-28`;
    if (iso >= today) return iso;
  }
  return null;
}
