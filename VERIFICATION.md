# Verification — 14 November 2026

The user flow is: team lead creates an employee activation link in the browser → authenticated API stores a hashed invitation in SQLite → employee activates → API records clock-in and clock-out → browser displays and exports the employee's history.

## Completed locally

- TypeScript: `tsc --noEmit` passes.
- Bun: 12 tests / 45 assertions pass using isolated temporary SQLite databases.
- Production build: 203.91 KB JavaScript bundle; development React code is excluded.
- Chromium desktop (1440 × 1000): sign-in, team page, employee creation, activation link handling in an already-open tab, activation, clock-in, clock-out, history search, CSV download, and sign-out pass.
- Chromium mobile (390 × 844): employee history page fits the viewport without document overflow.
- Browser: no uncaught JavaScript errors. Expected HTTP 401 responses occur when loading the signed-out workspace.
- CSV download: generated from the filtered employee history.
- Production read-only baseline: `/health` responds with 200; unauthenticated attendance reads respond with 401; POST without an Origin header responds with 403.

## Not performed

No production deployment or database/account changes were made. Production account login, volume backup restoration, active-user password resets, and automatic email delivery were not verified. See DEPLOYMENT.md for migration and rollback instructions. GitHub Actions is configured to run the local application checks on pushes and pull requests.
