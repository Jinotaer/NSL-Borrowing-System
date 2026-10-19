# LabTrack Backend

Offline-first Express + Mongoose API for university laboratory borrowing management.
Frontend (React/Electron) talks ONLY to this API — never to MongoDB directly.

## Quick start (Windows lab computer)

```powershell
# 1. Install MongoDB Community Server locally, ensure it runs on 27017
# 2. Install dependencies
cd server
npm install

# 3. Configure
Copy-Item .env.example .env
# edit .env → set JWT_SECRET (32+ random chars)

# 4. Dev run (local Mongo = primary DB, works with no internet)
npm run dev

# 5. Create first admin (one-time)
npm run seed:admin -- --id EMP-0001 --password "ChangeMe123!" --name "Lab Admin"
```

## Key design decisions

- **Local MongoDB is primary.** Every borrow/return commits locally first, then enqueues
  a `syncQueue` row with UUID `operationId` as cloud idempotency key.
- **Atomicity:** borrowing wraps txn + unit claim + movement + custody + sync
  enqueue in one MongoDB transaction. `claimAvailable` (status AVAILABLE→BORROWED)
  prevents race double-borrows.
- **Individual (barcode-tracked) units only** — every line borrows exactly one unit by `unitId`.
- **Overdue is derived** (`expectedReturnAt < now && outstanding > 0`), never stored.
- **No ID images** — `idCustody` stores booleans + timestamps only.
- **Audit is append-only** — no update/delete endpoints.
- **Disabled accounts are fully locked out** — login returns 403
  `AUTH_ACCOUNT_DISABLED`, every authenticated request re-checks `active`,
  and reset codes cannot be used by disabled accounts. Admins cannot disable
  their own account or the last active admin.
- **Password reset is email-code based** — `POST /auth/forgot-password`
  (always returns the same message so accounts cannot be enumerated) then
  `POST /auth/reset-password` with the 6-digit code (15-min expiry,
  5 attempts, single-use). Needs Gmail SMTP in `.env` (account + app
  password); without it, codes are server-logged in dev only.
- **Barcode format: Code 128 over the unit's own code** (`EQ-####` equipment, `APP-####`
  apparatus) validated by regex + multikey index. Catalog codes (`EQG-####`, `APPG-####`)
  identify a batch, not an object, so they are rejected on scan. Retired units are
  unborrowable but history is preserved.

## Implementation order

1. Project setup + DB connection  2. Models + indexes  3. Auth + RBAC
4. Equipment + units + barcode  5. Borrowing (transactional)  6. Returns (partial/multi)
7. Audit + movements  8. Reports + Excel  9. Sync queue + worker  10. Backup
11. Tests  12. Electron packaging + Atlas config

## Recovery (see docs/RECOVERY.md in repo root plan)

- App crash → reboot, Mongo replays journal, pending syncQueue resumes.
- Mongo failure → `mongorestore` latest `backups/` dump.
- Internet loss → keep working locally; sync worker retries with backoff.
- Duplicate cloud push → idempotency key returns 409→treated as success.
