import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("adds employee removal to an existing database without losing records", () => {
  const directory = mkdtempSync(join(tmpdir(), "mansora-migration-"));
  const db = new Database(join(directory, "attendance.sqlite"));
  try {
    db.exec(
      "CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT UNIQUE,role TEXT,password TEXT,invite_hash TEXT,invite_expires INTEGER); CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id TEXT,expires INTEGER); CREATE TABLE attendance(id TEXT PRIMARY KEY,employee_id TEXT,date TEXT,clock_in TEXT,clock_out TEXT,UNIQUE(employee_id,date));",
    );
    db.query("INSERT INTO users VALUES(?,?,?,?,?,?,?)").run(
      "existing",
      "Existing Employee",
      "existing@example.test",
      "employee",
      "synthetic-hash",
      null,
      null,
    );
    db.query("INSERT INTO attendance VALUES(?,?,?,?,?)").run(
      "record",
      "existing",
      "2026-01-01",
      "2026-01-01T08:00:00Z",
      "2026-01-01T17:00:00Z",
    );
    for (let run = 0; run < 2; run++) {
      const result = Bun.spawnSync(
        [
          process.execPath,
          "-e",
          `await import(${JSON.stringify(resolve(import.meta.dir, "../server.ts"))})`,
        ],
        {
          env: {
            ...process.env,
            RAILWAY_VOLUME_MOUNT_PATH: "",
            ACCOUNT_INVITATIONS: "[]",
            ATTENDANCE_TEST_DIR: directory,
            ATTENDANCE_TEST_IMPORT: "1",
          },
        },
      );
      expect(result.exitCode).toBe(0);
    }
    const user = db.query("SELECT * FROM users WHERE id='existing'").get() as {
      password: string;
      deactivated_at: number | null;
    };
    expect(user.password).toBe("synthetic-hash");
    expect(user.deactivated_at).toBeNull();
    expect(db.query("SELECT * FROM attendance").all()).toHaveLength(1);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
