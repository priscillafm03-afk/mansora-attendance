# Railway migration and rollback

## Existing service

- Project: Mansora Attendance
- Service: mansora-attendance
- Live URL: https://mansora-attendance-production.up.railway.app/
- Persistent volume: mansora-attendance-records, mounted at `/data`
- Database: `/data/attendance.sqlite`

The original service runs a Bun image and decompresses application code from `MANSORA_CODE_1` through `MANSORA_CODE_4`. Those variable values are deliberately absent from this repository. The application has been recovered into `server.ts`, `src/`, and `public/`.

## Before production migration

1. Run `bun install --frozen-lockfile` and `bun run check`.
2. Verify the app in a separate environment with synthetic accounts, including mobile widths.
3. Take a Railway volume backup and confirm the existing volume remains attached to this service at `/data`.
4. Preserve the existing `ACCOUNT_INVITATIONS` variable and all existing users. Do not seed replacement users or reset passwords. Keep one replica.
5. Keep the old deployment and embedded source variables available for rollback.

## Deploy repository source

Connect this GitHub repository to the existing service and use its Dockerfile and `railway.json`. Remove the previous embedded-code start command override; the new start command is `bun server.ts`. Keep port 3000, the domain target port, `/health`, and the `/data` mount. The Dockerfile sets `NODE_ENV=production`, which enables secure cookies.

The schema is compatible with the existing tables. Startup adds query indexes and does not delete attendance records, users, or sessions. No data export is needed for this migration.

After deployment, confirm `/health` returns HTTP 200, public assets load, existing accounts still sign in, employees only see their own attendance, team leads see the team, and filtered exports match the selected report. Use nonproduction accounts to verify clock-in and clock-out behavior before release.

## Roll back

Redeploy the previous successful Railway deployment and restore its embedded-code start command if needed. Keep the same persistent volume. The new indexes do not prevent the old application from reading the database. Restoring a volume backup is a separate recovery action and can overwrite attendance recorded since that backup; do not restore it merely to roll back application code.

## Secrets and backups

Do not commit Railway variable exports, `.env`, SQLite databases, user credentials, or activation links. This repository can be public without exposing runtime account data, but a private repository is reasonable for an internal team application. Railway backup scheduling and restore drills must be configured and verified in the Railway dashboard; they are not implied by the existence of a persistent volume.
