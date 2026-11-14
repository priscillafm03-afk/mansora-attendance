import { describe, expect, test } from "bun:test";
import { csv, hours, late, validRange, type Row } from "../src/attendance";
const row: Row = {
  id: "test",
  employee_id: "employee",
  name: "Example Employee",
  date: "2026-11-14",
  clock_in: "2026-11-14T08:00:00.000Z",
  clock_out: "2026-11-14T16:30:00.000Z",
};
describe("attendance reporting", () => {
  test("uses the precise 8 am boundary", () => {
    expect(late(row)).toBe(false);
    expect(late({ ...row, clock_in: "2026-11-14T08:00:01.000Z" })).toBe(true);
  });
  test("counts hours across midnight", () =>
    expect(hours({ ...row, clock_out: "2026-11-15T01:00:00.000Z" })).toBe(17));
  test("rejects reversed, blank, and excessive ranges", () => {
    expect(validRange("2026-11-14", "2026-11-01")).toBe(false);
    expect(validRange("", "")).toBe(false);
    expect(validRange("2024-01-01", "2026-01-01")).toBe(false);
  });
  test("exports exactly supplied rows and neutralizes formulas", () => {
    const result = csv([{ ...row, name: '=HYPERLINK("example")' }]);
    expect(result).toContain('"\'=HYPERLINK(""example"")"');
    expect(result.split("\r\n")).toHaveLength(2);
    expect(result).toContain('"8.50"');
  });
});
