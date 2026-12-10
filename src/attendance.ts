export interface Row {
  id: string;
  employee_id: string;
  name: string;
  date: string;
  clock_in: string;
  clock_out: string | null;
}
export interface Staff {
  id: string;
  name: string;
  email: string;
  active: number;
  deactivated_at: number | null;
}
export interface Workspace {
  admin: boolean;
  profile: { id: string; name: string; role: string };
  employee: { id: string; name: string } | null;
  email: string;
  rows: Row[];
  staff: Staff[];
  open: Row | null;
  today: Row | null;
}
export const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
export const time = (value: string | null) =>
  value
    ? new Date(value).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Africa/Accra",
      })
    : "—";
export const late = (row: Row) =>
  new Date(row.clock_in).getTime() > Date.parse(row.date + "T08:00:00Z");
export const hours = (row: Row) =>
  row.clock_out
    ? Math.max(
        0,
        (Date.parse(row.clock_out) - Date.parse(row.clock_in)) / 3600000,
      )
    : 0;
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
export function validRange(from: string, to: string) {
  return (
    !!from &&
    !!to &&
    from <= to &&
    Date.parse(to) - Date.parse(from) <= 366 * 86400000
  );
}
export function csv(rows: Row[]) {
  const cell = (value: unknown) =>
    '"' +
    String(value ?? "")
      .replace(/^[=+@\-\t\r\n]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  return (
    "\uFEFF" +
    [
      [
        "Employee",
        "Date",
        "Clock in (Ghana)",
        "Clock out (Ghana)",
        "Hours",
        "Arrival",
      ],
      ...rows.map((row) => [
        row.name,
        row.date,
        time(row.clock_in),
        time(row.clock_out),
        row.clock_out ? hours(row).toFixed(2) : "",
        late(row) ? "After 8:00 am" : "On time",
      ]),
    ]
      .map((row) => row.map(cell).join(","))
      .join("\r\n")
  );
}
