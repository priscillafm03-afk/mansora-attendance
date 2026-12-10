# Mansora Attendance

The Mansora team attendance app, recovered from its original Railway deployment and converted into maintainable React/TypeScript and Bun source. The existing purple-and-gold design and SQLite table structure are preserved.

## What is improved

- Daily exports contain the selected day's matching records. History exports use the selected date range and filters, across all table pages.
- Search, attendance status filters, pagination, and completed-hours totals make the register easier to review.
- Team counts and greetings use account data rather than fixed names and numbers.
- Team leads can add employees, remove access and restore former employees. Removal revokes sessions and pending activation links while preserving attendance history. Restored pending accounts need a new invitation.
- Team leads can generate replacement activation links for pending accounts. Links expire after seven days and are used once; share them privately. The app does not send email.
- Date ranges validate real calendar dates and allow up to 366 elapsed days. Queries no longer silently discard records beyond 1,000 rows.
- Client requests cancel when a date selection changes; stale results cannot overwrite the current register. Clock actions apply to the current workday, independently of the report date.
- CSV values escape quotes and neutralize spreadsheet formula prefixes. Late arrival uses the precise 08:00:00 Ghana-time boundary.
- Sign-out checks the server response; API requests validate origin, JSON, body size, and account permissions.
- Indexed reporting queries, a reproducible Docker build, automated checks, and deployment documentation replace the embedded-code deployment approach.

## Run locally

Install Bun 1.4.4, then:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run build
bun start
```

Open http://localhost:3000. A new local database has no accounts. Existing production users are stored in the Railway volume; they are not included in this repository.

To seed a separate development installation, `ACCOUNT_INVITATIONS` accepts a JSON array of `{id,name,email,role,hash,expires}` records, where `role` is `admin` or `employee`, `hash` is the SHA-256 hexadecimal hash of a securely generated activation token, and `expires` is an expiry time in Unix milliseconds. Activate using `http://localhost:3000/#activate=TOKEN`. Never commit invitation values or tokens. Seeding uses `INSERT OR IGNORE` and does not overwrite existing accounts.

## Check the application

```sh
bun run check
```

Runs TypeScript checks, isolated SQLite API and reporting tests, and the production frontend build. Tests use temporary databases and synthetic accounts. They cover activation/reinvitation, duplicate clock-ins, overnight clock-outs, role boundaries, employee record isolation, session invalidation, range validation, request rejection, hours, and safe CSV output. GitHub Actions runs the same checks.

Browser verification should cover administrator team management, employee activation and clock actions, filtered history exports, and mobile layouts. Do not record test attendance in production.

## Railway deployment

See [DEPLOYMENT.md](DEPLOYMENT.md). The original live service uses a persistent `/data` volume. Keep that volume and existing account variables when migrating. `railway.json` and `Dockerfile` describe the new deployment; linking this repository alone does not prove production has been migrated.

## Operational limits

- One attendance record per employee per Ghana calendar day; an open overnight shift must be clocked out before another arrival.
- Hours are elapsed shift time, including breaks. This is an attendance register, not payroll or a leave-management system.
- Team management creates employee accounts and reissues pending activation links. Password resets for active users, attendance corrections, audit trails, and automatic email delivery remain future work.
- SQLite runs on a single persistent-volume service. Keep one replica. Configure Railway volume backups and test restoration separately.
- The repository contains application code and the public brand logo only. Production attendance data, passwords, invitation settings, and deployment credentials must remain private.
