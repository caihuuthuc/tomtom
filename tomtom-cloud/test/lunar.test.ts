import { expect, test } from "vitest";
import { solarToLunar } from "../src/lunar";

test.each([
  // Sóc sát nửa đêm: ngày cuối tháng từng ra "ngày 0"
  ["2054-05-07", 30, 3, 2054, false],
  ["2054-05-08", 1, 4, 2054, false],
  ["2062-04-09", 30, 2, 2062, false],
  ["2062-04-10", 1, 3, 2062, false],
  // Giao thừa và mùng 1
  ["2024-02-09", 30, 12, 2023, false],
  ["2024-02-10", 1, 1, 2024, false],
  ["2025-01-28", 29, 12, 2024, false],
  ["2025-01-29", 1, 1, 2025, false],
  ["2026-02-16", 29, 12, 2025, false],
  ["2026-02-17", 1, 1, 2026, false],
  // Tháng nhuận ở các vị trí khác nhau
  ["2020-05-23", 1, 4, 2020, true],
  ["2017-07-23", 1, 6, 2017, true],
  ["2014-10-24", 1, 9, 2014, true],
  ["2033-12-22", 1, 11, 2033, true],
])("%s", (iso, day, month, year, leap) => {
  expect(solarToLunar(iso)).toEqual({ day, month, year, leap });
});
