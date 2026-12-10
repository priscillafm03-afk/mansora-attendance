import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
const dir = mkdtempSync(join(tmpdir(), "mansora-test-"));
process.env.ATTENDANCE_TEST_DIR = dir;
process.env.ATTENDANCE_TEST_IMPORT = "1";
delete process.env.RAILWAY_VOLUME_MOUNT_PATH;
delete process.env.ACCOUNT_INVITATIONS;
const { handle } = await import("../server");
const db = new Database(join(dir, "attendance.sqlite"));
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const origin = "http://localhost:3000";
let admin = "",
  employee = "",
  other = "";
function request(
  path: string,
  body?: unknown,
  cookie?: string,
  headers: Record<string, string> = {},
) {
  return handle(
    new Request(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined
          ? {}
          : { origin, "Content-Type": "application/json" }),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}
async function login(email: string) {
  const response = await request("/api/login", {
    email,
    password: "Test-password-only-123",
  });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!.split(";")[0];
}
beforeAll(async () => {
  const pw = await Bun.password.hash("Test-password-only-123", {
    algorithm: "argon2id",
    memoryCost: 19456,
    timeCost: 2,
  });
  for (const [id, role] of [
    ["admin", "admin"],
    ["employee", "employee"],
    ["other", "employee"],
  ])
    db.query(
      "INSERT INTO users(id,name,email,role,password) VALUES(?,?,?,?,?)",
    ).run(id, "Test " + id, id + "@example.test", role, pw);
  admin = await login("admin@example.test");
  employee = await login("employee@example.test");
  other = await login("other@example.test");
});
afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
describe("authenticated attendance and team lifecycle", () => {
  test("health, public assets and unauthenticated access", async () => {
    expect((await request("/health")).status).toBe(200);
    expect(
      (await request("/")).headers.get("content-security-policy"),
    ).not.toContain("script-src 'self' 'unsafe-inline'");
    expect((await request("/api/attendance")).status).toBe(401);
  });
  test("rejects cross-origin, malformed JSON and oversized request bodies", async () => {
    expect(
      (
        await request("/api/attendance", { action: "in" }, employee, {
          origin: "https://untrusted.example",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await handle(
          new Request(origin + "/api/login", {
            method: "POST",
            headers: { origin },
            body: "{",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await request("/api/login", { email: "x".repeat(9000) })).status,
    ).toBe(413);
  });
  test("accepts Railway HTTPS origins behind its HTTP proxy", async () => {
    process.env.RAILWAY_PUBLIC_DOMAIN = "attendance.example.test";
    try {
      expect(
        (
          await request("/api/login", {}, undefined, {
            origin: "https://attendance.example.test",
          })
        ).status,
      ).toBe(401);
      expect((await request("/api/login", {})).status).toBe(403);
    } finally {
      delete process.env.RAILWAY_PUBLIC_DOMAIN;
    }
  });
  test("validates real dates and bounded ranges", async () => {
    for (const range of [
      "from=2026-02-30&to=2026-03-01",
      "from=2026-11-14&to=2026-11-01",
      "from=2020-01-01&to=2026-11-14",
    ])
      expect(
        (await request("/api/attendance?" + range, undefined, admin)).status,
      ).toBe(400);
  });
  test("prevents duplicate arrivals, limits employee visibility, and saves departures", async () => {
    expect(
      (await request("/api/attendance", { action: "in" }, employee)).status,
    ).toBe(200);
    expect(
      (await request("/api/attendance", { action: "in" }, employee)).status,
    ).toBe(409);
    const own = await (
      await request("/api/attendance", undefined, employee)
    ).json();
    expect(own.rows).toHaveLength(1);
    expect(own.profile.name).toBe("Test employee");
    expect(own.staff).toHaveLength(0);
    expect(
      (await (await request("/api/attendance", undefined, other)).json()).rows,
    ).toHaveLength(0);
    expect(
      (await (await request("/api/attendance", undefined, admin)).json()).rows,
    ).toHaveLength(1);
    expect(
      (await request("/api/attendance", { action: "in" }, admin)).status,
    ).toBe(403);
    expect(
      (await request("/api/attendance", { action: "out" }, employee)).status,
    ).toBe(200);
    expect(
      (await request("/api/attendance", { action: "out" }, employee)).status,
    ).toBe(409);
  });
  test("closes a previous-day shift before allowing another arrival", async () => {
    db.query(
      "INSERT INTO attendance VALUES('overnight','other','2020-01-01','2020-01-01T23:00:00Z',NULL)",
    ).run();
    expect(
      (await request("/api/attendance", { action: "in" }, other)).status,
    ).toBe(409);
    expect(
      (await request("/api/attendance", { action: "out" }, other)).status,
    ).toBe(200);
  });
  test("team lead creates and replaces a private, one-use activation link", async () => {
    expect(
      (
        await request(
          "/api/team",
          {
            action: "invite",
            name: "Blocked Employee",
            email: "blocked@example.test",
          },
          employee,
        )
      ).status,
    ).toBe(403);
    const response = await request(
      "/api/team",
      { action: "invite", name: "New Employee", email: "new@example.test" },
      admin,
    );
    expect(response.status).toBe(200);
    const first = await response.json();
    const user = db
      .query("SELECT id FROM users WHERE email='new@example.test'")
      .get() as { id: string };
    const replacement = await (
      await request("/api/team", { action: "reinvite", id: user.id }, admin)
    ).json();
    const firstToken = new URL(first.activationUrl).hash.slice(
        "#activate=".length,
      ),
      token = new URL(replacement.activationUrl).hash.slice(
        "#activate=".length,
      );
    expect(
      (
        await request("/api/activate", {
          token: firstToken,
          password: "Activation-password-123",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request("/api/activate", {
          token,
          password: "Activation-password-123",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("/api/activate", {
          token,
          password: "Activation-password-123",
        })
      ).status,
    ).toBe(400);
    expect(
      (await request("/api/team", { action: "reinvite", id: user.id }, admin))
        .status,
    ).toBe(409);
    expect(
      (
        await request(
          "/api/team",
          { action: "invite", name: "Duplicate", email: "new@example.test" },
          admin,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        db.query("SELECT invite_hash FROM users WHERE id=?").get(user.id) as {
          invite_hash: null;
        }
      ).invite_hash,
    ).toBeNull();
  });
  test("removal revokes access, preserves records and supports restoration", async () => {
    const invitation = await (
      await request(
        "/api/team",
        {
          action: "invite",
          name: "Leaving Employee",
          email: "leaving@example.test",
        },
        admin,
      )
    ).json();
    const token = new URL(invitation.activationUrl).hash.slice(
      "#activate=".length,
    );
    const activated = await request("/api/activate", {
      token,
      password: "Test-password-only-123",
    });
    expect(activated.status).toBe(200);
    const cookie = activated.headers.get("set-cookie")!.split(";")[0];
    const person = db
      .query("SELECT id FROM users WHERE email=?")
      .get("leaving@example.test") as { id: string };
    expect(
      (await request("/api/attendance", { action: "in" }, cookie)).status,
    ).toBe(200);
    expect(
      (await request("/api/team", { action: "deactivate", id: person.id }))
        .status,
    ).toBe(401);
    expect(
      (
        await request(
          "/api/team",
          { action: "deactivate", id: person.id },
          employee,
        )
      ).status,
    ).toBe(403);
    expect(
      (await request("/api/team", { action: "deactivate", id: "admin" }, admin))
        .status,
    ).toBe(404);
    expect(
      (await request("/api/team", { action: "restore", id: "missing" }, admin))
        .status,
    ).toBe(404);
    expect(
      (
        await request(
          "/api/team",
          { action: "deactivate", id: person.id },
          admin,
        )
      ).status,
    ).toBe(200);
    expect((await request("/api/attendance", undefined, cookie)).status).toBe(
      401,
    );
    expect(
      (await request("/api/attendance", { action: "out" }, cookie)).status,
    ).toBe(401);
    expect(
      (
        await request("/api/login", {
          email: "leaving@example.test",
          password: "Test-password-only-123",
        })
      ).status,
    ).toBe(401);
    expect(
      db.query("SELECT * FROM sessions WHERE user_id=?").all(person.id),
    ).toHaveLength(0);
    const report = await (
      await request("/api/attendance", undefined, admin)
    ).json();
    expect(
      report.rows.some(
        (r: { employee_id: string }) => r.employee_id === person.id,
      ),
    ).toBe(true);
    expect(
      report.staff.find((r: { id: string }) => r.id === person.id)
        .deactivated_at,
    ).toBeGreaterThan(0);
    expect(
      (
        await request(
          "/api/team",
          { action: "restore", id: person.id },
          employee,
        )
      ).status,
    ).toBe(403);
    expect(
      (await request("/api/team", { action: "restore", id: person.id }, admin))
        .status,
    ).toBe(200);
    // Revoked sessions stay invalid after restoration.
    expect((await request("/api/attendance", undefined, cookie)).status).toBe(
      401,
    );
    const restoredCookie = await login("leaving@example.test");
    expect(
      (await request("/api/attendance", { action: "out" }, restoredCookie))
        .status,
    ).toBe(200);
  });
  test("removing pending employees revokes links even after restoration", async () => {
    const invite = await (
      await request(
        "/api/team",
        {
          action: "invite",
          name: "Pending Employee",
          email: "pending@example.test",
        },
        admin,
      )
    ).json();
    const person = db
      .query("SELECT id FROM users WHERE email=?")
      .get("pending@example.test") as { id: string };
    const oldToken = new URL(invite.activationUrl).hash.slice(
      "#activate=".length,
    );
    expect(
      (
        await request(
          "/api/team",
          { action: "deactivate", id: person.id },
          admin,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await request(
          "/api/team",
          { action: "deactivate", id: person.id },
          admin,
        )
      ).status,
    ).toBe(200);
    expect(
      (await request("/api/team", { action: "reinvite", id: person.id }, admin))
        .status,
    ).toBe(409);
    expect(
      (
        await request("/api/activate", {
          token: oldToken,
          password: "Test-password-only-123",
        })
      ).status,
    ).toBe(400);
    expect(
      (await request("/api/team", { action: "restore", id: person.id }, admin))
        .status,
    ).toBe(200);
    expect(
      (
        await request("/api/activate", {
          token: oldToken,
          password: "Test-password-only-123",
        })
      ).status,
    ).toBe(400);
    const fresh = await (
      await request("/api/team", { action: "reinvite", id: person.id }, admin)
    ).json();
    const token = new URL(fresh.activationUrl).hash.slice("#activate=".length);
    expect(
      (
        await request("/api/activate", {
          token,
          password: "Test-password-only-123",
        })
      ).status,
    ).toBe(200);
  });
  test("storage inventory is administrator-only and never returns secrets", async () => {
    expect((await request("/api/storage-status")).status).toBe(401);
    expect((await request("/api/storage-status", undefined, employee)).status).toBe(403);
    const result = await request("/api/storage-status", undefined, admin);
    expect(result.status).toBe(200);
    const inventory = await result.json();
    const file = inventory.files.find((f: { name: string }) => f.name === "attendance.sqlite");
    expect(file.attendanceCount.count).toBeGreaterThan(0);
    expect(file.accounts.some((a: { activated: number }) => a.activated === 1)).toBe(true);
    for (const account of file.accounts) {
      expect(account).not.toHaveProperty("password");
      expect(account).not.toHaveProperty("invite_hash");
    }
  });
  test("invalidates sessions on sign-out", async () => {
    expect((await request("/api/logout", {}, employee)).status).toBe(200);
    expect((await request("/api/attendance", undefined, employee)).status).toBe(
      401,
    );
  });
  test("does not disclose hashes, invitations or passwords in attendance data", async () => {
    const result = await (
      await request("/api/attendance", undefined, admin)
    ).json();
    const serialized = JSON.stringify(result);
    for (const field of ["password", "invite_hash", "token_hash"])
      expect(serialized).not.toContain(field);
    expect(
      db.query("SELECT token_hash FROM sessions LIMIT 1").get(),
    ).toBeTruthy();
    expect(hash(admin)).toHaveLength(64);
  });
});
