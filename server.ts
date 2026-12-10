const HTML = await Bun.file(
  new URL("./public/index.html", import.meta.url),
).text();
const CSS = await Bun.file(
  new URL("./public/style.css", import.meta.url),
).text();
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const dir =
  Bun.env.RAILWAY_VOLUME_MOUNT_PATH ||
  Bun.env.ATTENDANCE_TEST_DIR ||
  Bun.env.DATA_DIR;
let db: Database | null = null;
if (dir) {
  mkdirSync(dir, { recursive: true });
  db = new Database(dir + "/attendance.sqlite", { create: true });
  // Preserve a consistent pre-migration snapshot on the existing Railway volume.
  const snapshot = dir + "/attendance-before-github-32d6a65.sqlite";
  if (
    Bun.env.RAILWAY_VOLUME_MOUNT_PATH &&
    !existsSync(snapshot) &&
    db
      .query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='users'",
      )
      .get()
  ) {
    db.exec("VACUUM INTO '" + snapshot.replaceAll("'", "''") + "'");
    console.info(
      "Pre-migration attendance snapshot saved on the persistent volume.",
    );
  }
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,role TEXT NOT NULL,password TEXT,invite_hash TEXT,invite_expires INTEGER); CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY,employee_id TEXT NOT NULL,date TEXT NOT NULL,clock_in TEXT NOT NULL,clock_out TEXT,UNIQUE(employee_id,date)); CREATE TABLE IF NOT EXISTS rate_limit (key TEXT PRIMARY KEY,attempts INTEGER NOT NULL,reset_at INTEGER NOT NULL)",
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance(date); CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires); CREATE INDEX IF NOT EXISTS users_invite_idx ON users(invite_hash)",
  );
  if (
    !(db.query("PRAGMA table_info(users)").all() as { name: string }[]).some(
      (column) => column.name === "deactivated_at",
    )
  ) {
    db.exec("ALTER TABLE users ADD COLUMN deactivated_at INTEGER");
  }
  let seeds: any[] = [];
  try {
    seeds = JSON.parse(Bun.env.ACCOUNT_INVITATIONS || "[]");
  } catch {}
  for (const u of seeds)
    db.query(
      "INSERT OR IGNORE INTO users(id,name,email,role,invite_hash,invite_expires) VALUES(?,?,?,?,?,?)",
    ).run(u.id, u.name, u.email.toLowerCase(), u.role, u.hash, u.expires);
}
const day = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Accra",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const secure =
  Bun.env.ATTENDANCE_TEST_DIR || Bun.env.NODE_ENV !== "production"
    ? ""
    : " Secure;";
const cookie = (v: string, age = 43200) =>
  "mansora_session=" +
  v +
  "; Path=/; HttpOnly;" +
  secure +
  " SameSite=Strict; Max-Age=" +
  age;
function json(d: any, status = 200, extra: any = {}) {
  return Response.json(d, {
    status,
    headers: { "Cache-Control": "no-store", ...extra },
  });
}
function user(req: Request) {
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("mansora_session="))
    ?.slice(16);
  if (!token || !db) return null;
  return db
    .query(
      "SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires>? AND u.deactivated_at IS NULL",
    )
    .get(hash(token), Date.now()) as any;
}
function rate(req: Request, key: string) {
  if (!db) return false;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
  const k = hash(ip + key);
  const now = Date.now();
  db.query(
    "INSERT INTO rate_limit(key,attempts,reset_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN reset_at<? THEN 1 ELSE attempts+1 END,reset_at=CASE WHEN reset_at<? THEN ? ELSE reset_at END",
  ).run(k, now + 900000, now, now, now + 900000);
  return (
    (db.query("SELECT attempts FROM rate_limit WHERE key=?").get(k) as any)
      .attempts <= 12
  );
}
async function session(u: any) {
  const token = randomBytes(32).toString("base64url");
  db!.query("DELETE FROM sessions WHERE expires<?").run(Date.now());
  const created = db!.transaction(() => {
    const current = db!
      .query("SELECT id FROM users WHERE id=? AND deactivated_at IS NULL")
      .get(u.id);
    if (!current) return false;
    db!
      .query("INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)")
      .run(hash(token), u.id, Date.now() + 43200000);
    return true;
  })();
  if (!created)
    return json(
      { error: "This account no longer has access. Contact your team lead." },
      401,
    );
  return json({ ok: true }, 200, { "Set-Cookie": cookie(token) });
}
// Administrator-only, read-only inventory for checking missing attendance.
function storageStatus() {
  if (!dir) return { storageConfigured: false, files: [] };
  const entries = readdirSync(dir, { withFileTypes: true });
  const directoryEntries = entries.map((entry) => {
    const info = statSync(dir + "/" + entry.name);
    return { name: entry.name, isFile: entry.isFile(), sizeBytes: info.size, modifiedAt: info.mtime.toISOString() };
  });
  const files = entries
    .filter((entry) => entry.isFile() && /\.(sqlite3?|db)(\.(bak|backup))?$/.test(entry.name))
    .map((entry) => {
      const path = dir + "/" + entry.name;
      const file = { name: entry.name, sizeBytes: statSync(path).size };
      let source: Database | null = null;
      try {
        source = new Database(path, { readonly: true });
        const tables = source.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
        const tableNames = tables.map((table) => table.name);
        const usersColumns = tableNames.includes("users") ? source.query("PRAGMA table_info(users)").all() as { name: string }[] : [];
        const userFields = usersColumns.map((column) => column.name);
        const accounts = ["id", "name", "email", "role", "password"].every((field) => userFields.includes(field))
          ? source.query("SELECT id,name,email,role,password IS NOT NULL AS activated FROM users ORDER BY name").all() : [];
        const attendanceColumns = tableNames.includes("attendance") ? source.query("PRAGMA table_info(attendance)").all() as { name: string }[] : [];
        const attendanceFields = attendanceColumns.map((column) => column.name);
        const attendance = ["employee_id", "date"].every((field) => attendanceFields.includes(field))
          ? source.query("SELECT employee_id,COUNT(*) AS records,MIN(date) AS firstDate,MAX(date) AS lastDate FROM attendance GROUP BY employee_id").all() : [];
        const attendanceCount = tableNames.includes("attendance") ? source.query("SELECT COUNT(*) AS count FROM attendance").get() : null;
        return { ...file, tables: tableNames, userFields, accounts, attendanceFields, attendanceCount, attendance };
      } catch { return { ...file, error: "Could not read this database." }; }
      finally { source?.close(); }
    });
  return { storageConfigured: true, directoryEntries, files };
}
function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export async function handle(req: Request) {
  const url = new URL(req.url),
    path = url.pathname;
  const security = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  };
  if (path === "/health") return json({ ok: !!db }, db ? 200 : 503);
  if (path === "/" && req.method === "GET")
    return new Response(HTML, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        ...security,
      },
    });
  if (path === "/client.js")
    return new Response(
      Bun.file(new URL("./public/client.js", import.meta.url)),
      {
        headers: {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
          ...security,
        },
      },
    );
  if (path === "/style.css")
    return new Response(CSS, {
      headers: { "Content-Type": "text/css; charset=utf-8", ...security },
    });
  if (path === "/mansora-logo.jpeg")
    return new Response(
      Bun.file(new URL("./public/mansora-logo.jpeg", import.meta.url)),
      { headers: { "Content-Type": "image/jpeg", ...security } },
    );
  if (!path.startsWith("/api/")) return json({ error: "Not found." }, 404);
  if (!db)
    return json(
      {
        error:
          "Attendance storage is being prepared. Please try again shortly.",
      },
      503,
    );
  if (req.method === "POST") {
    const origin = req.headers.get("origin");
    const publicOrigin = Bun.env.RAILWAY_PUBLIC_DOMAIN
      ? "https://" + Bun.env.RAILWAY_PUBLIC_DOMAIN
      : url.origin;
    if (!origin || origin !== publicOrigin)
      return json({ error: "Invalid request origin." }, 403);
    const body = await req.text();
    if (new TextEncoder().encode(body).length > 8192)
      return json({ error: "Request too large." }, 413);
    if (body) {
      try {
        JSON.parse(body);
      } catch {
        return json({ error: "Send valid JSON." }, 400);
      }
    }
    req = new Request(req.url, {
      method: req.method,
      headers: req.headers,
      body: body || undefined,
    });
  }
  try {
    if (path === "/api/login" && req.method === "POST") {
      const b = (await req.json()) as any;
      const email = String(b?.email || "")
        .trim()
        .toLowerCase();
      if (!rate(req, "login") || !rate(req, email))
        return json(
          { error: "Too many attempts. Please wait 15 minutes." },
          429,
        );
      const u = db.query("SELECT * FROM users WHERE email=?").get(email) as any;
      const pw = typeof b.password === "string" ? b.password : "";
      if (
        !u?.password ||
        u.deactivated_at != null ||
        pw.length > 256 ||
        !(await Bun.password.verify(pw, u.password))
      )
        return json(
          {
            error:
              "Email or password is incorrect. New users must use their activation link first.",
          },
          401,
        );
      return session(u);
    }
    if (path === "/api/activate" && req.method === "POST") {
      if (!rate(req, "activate"))
        return json(
          { error: "Too many attempts. Please wait 15 minutes." },
          429,
        );
      const b = (await req.json()) as any;
      if (
        typeof b.password !== "string" ||
        b.password.length < 12 ||
        b.password.length > 128
      )
        return json(
          { error: "Choose a password between 12 and 128 characters." },
          400,
        );
      if (typeof b.token !== "string" || b.token.length > 128)
        return json({ error: "Invalid activation link." }, 400);
      const u = db
        .query(
          "SELECT * FROM users WHERE invite_hash=? AND invite_expires>? AND password IS NULL AND deactivated_at IS NULL",
        )
        .get(hash(b.token), Date.now()) as any;
      if (!u)
        return json(
          {
            error:
              "This activation link is invalid, expired or already used. Contact your team lead.",
          },
          400,
        );
      const pw = await Bun.password.hash(b.password, {
        algorithm: "argon2id",
        memoryCost: 19456,
        timeCost: 2,
      });
      const result = db
        .query(
          "UPDATE users SET password=?,invite_hash=NULL,invite_expires=NULL WHERE id=? AND password IS NULL AND invite_hash=? AND deactivated_at IS NULL",
        )
        .run(pw, u.id, hash(b.token));
      if (!result.changes)
        return json({ error: "This activation link was already used." }, 409);
      return session(u);
    }
    const u = user(req);
    if (!u) return json({ error: "Please sign in." }, 401);
    if (path === "/api/storage-status" && req.method === "GET") {
      if (u.role !== "admin") return json({ error: "Administrator access required." }, 403);
      return json(storageStatus());
    }
    if (path === "/api/logout" && req.method === "POST") {
      const token = req.headers
        .get("cookie")
        ?.split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith("mansora_session="))
        ?.slice(16);
      if (token)
        db.query("DELETE FROM sessions WHERE token_hash=?").run(hash(token));
      return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
    }
    if (path === "/api/team" && req.method === "POST") {
      if (u.role !== "admin")
        return json(
          { error: "Only the team lead can manage employee accounts." },
          403,
        );
      const b = (await req.json()) as any;
      if (b.action === "deactivate" || b.action === "restore") {
        const employee = db
          .query(
            "SELECT id,deactivated_at FROM users WHERE id=? AND role='employee'",
          )
          .get(String(b.id || "")) as any;
        if (!employee) return json({ error: "Employee not found." }, 404);
        if (b.action === "deactivate") {
          db.transaction(() => {
            db!
              .query(
                "UPDATE users SET deactivated_at=COALESCE(deactivated_at,?),invite_hash=NULL,invite_expires=NULL WHERE id=? AND role='employee'",
              )
              .run(Date.now(), employee.id);
            db!.query("DELETE FROM sessions WHERE user_id=?").run(employee.id);
          })();
          return json({
            ok: true,
            message:
              "Employee removed. Access is blocked and attendance history is preserved.",
          });
        }
        db.query(
          "UPDATE users SET deactivated_at=NULL WHERE id=? AND role='employee'",
        ).run(employee.id);
        return json({
          ok: true,
          message:
            "Employee restored. Activated accounts can sign in again. Pending accounts need a new activation link.",
        });
      }
      if (b.action !== "invite" && b.action !== "reinvite")
        return json({ error: "Unknown team action." }, 400);
      let id: string;
      if (b.action === "invite") {
        const name = typeof b.name === "string" ? b.name.trim() : "";
        const email =
          typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
        if (
          name.length < 2 ||
          name.length > 100 ||
          email.length > 254 ||
          !/^\S+@\S+\.\S+$/.test(email)
        )
          return json({ error: "Enter a name and valid email address." }, 400);
        const existing = db
          .query("SELECT id,deactivated_at FROM users WHERE email=?")
          .get(email) as any;
        if (existing)
          return json(
            {
              error:
                existing.deactivated_at != null
                  ? "A former employee uses this email. Open Former employees and restore their account."
                  : "An account already uses this email address.",
            },
            409,
          );
        id = crypto.randomUUID();
        db.query(
          "INSERT INTO users(id,name,email,role) VALUES(?,?,?,'employee')",
        ).run(id, name, email);
      } else {
        const employee = db
          .query(
            "SELECT id,password,deactivated_at FROM users WHERE id=? AND role='employee'",
          )
          .get(String(b.id || "")) as any;
        if (!employee) return json({ error: "Employee not found." }, 404);
        if (employee.deactivated_at != null)
          return json(
            {
              error:
                "Restore this employee before creating an activation link.",
            },
            409,
          );
        if (employee.password)
          return json({ error: "This account is already active." }, 409);
        id = employee.id;
      }
      const token = randomBytes(32).toString("base64url"),
        expires = Date.now() + 7 * 86400000;
      db.query(
        "UPDATE users SET invite_hash=?,invite_expires=? WHERE id=? AND password IS NULL AND deactivated_at IS NULL",
      ).run(hash(token), expires, id);
      return json({
        ok: true,
        activationUrl:
          (Bun.env.RAILWAY_PUBLIC_DOMAIN
            ? "https://" + Bun.env.RAILWAY_PUBLIC_DOMAIN
            : url.origin) +
          "/#activate=" +
          token,
        expires: new Date(expires).toISOString(),
        message:
          "Activation link created. Share it privately with this employee.",
      });
    }
    if (path === "/api/attendance" && req.method === "GET") {
      const from = url.searchParams.get("from") || day().slice(0, 7) + "-01",
        to = url.searchParams.get("to") || day();
      if (
        !validDate(from) ||
        !validDate(to) ||
        from > to ||
        Date.parse(to) - Date.parse(from) > 366 * 86400000
      )
        return json(
          { error: "Choose a valid date range of up to one year." },
          400,
        );
      const admin = u.role === "admin",
        args: any[] = [from, to];
      if (!admin) args.push(u.id);
      const rows = db
        .query(
          "SELECT a.*,u.name FROM attendance a JOIN users u ON u.id=a.employee_id WHERE a.date BETWEEN ? AND ?" +
            (admin ? "" : " AND a.employee_id=?") +
            " ORDER BY a.clock_in DESC",
        )
        .all(...args);
      const staff = admin
        ? db
            .query(
              "SELECT id,name,email,password IS NOT NULL AS active,deactivated_at FROM users WHERE role='employee' ORDER BY name",
            )
            .all()
        : [];
      return json({
        profile: { id: u.id, name: u.name, role: u.role },
        admin,
        employee: admin ? null : { id: u.id, name: u.name },
        email: u.email,
        rows,
        staff,
        open: admin
          ? null
          : db
              .query(
                "SELECT * FROM attendance WHERE employee_id=? AND clock_out IS NULL",
              )
              .get(u.id),
        today: admin
          ? null
          : db
              .query("SELECT * FROM attendance WHERE employee_id=? AND date=?")
              .get(u.id, day()),
      });
    }
    if (path === "/api/attendance" && req.method === "POST") {
      if (u.role !== "employee")
        return json(
          { error: "Only employee accounts can clock attendance." },
          403,
        );
      const b = (await req.json()) as any,
        now = new Date().toISOString();
      if (b.action === "in") {
        const result = db.transaction(() => {
          if (
            db!
              .query(
                "SELECT id FROM attendance WHERE employee_id=? AND clock_out IS NULL",
              )
              .get(u.id)
          )
            return false;
          try {
            db!
              .query(
                "INSERT INTO attendance(id,employee_id,date,clock_in) VALUES(?,?,?,?)",
              )
              .run(crypto.randomUUID(), u.id, day(), now);
            return true;
          } catch {
            return false;
          }
        })();
        return result
          ? json({ ok: true, message: "Clock-in saved. Have a good day!" })
          : json(
              {
                error:
                  "You have already clocked in today or have an open shift.",
              },
              409,
            );
      }
      if (b.action === "out") {
        const r = db
          .query(
            "UPDATE attendance SET clock_out=? WHERE employee_id=? AND clock_out IS NULL",
          )
          .run(now, u.id);
        return r.changes
          ? json({
              ok: true,
              message: "Clock-out saved. Your workday is complete.",
            })
          : json({ error: "No open shift. Clock in first." }, 409);
      }
      return json({ error: "Unknown action." }, 400);
    }
    return json({ error: "Not found." }, 404);
  } catch {
    return json(
      { error: "Could not complete the request. Refresh before trying again." },
      500,
    );
  }
}
if (!Bun.env.ATTENDANCE_TEST_IMPORT)
  Bun.serve({
    port: Number(Bun.env.PORT || 3000),
    hostname: "0.0.0.0",
    maxRequestBodySize: 8192,
    fetch: handle,
  });
