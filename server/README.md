# LabTrack Backend

Offline-first Express + Mongoose API for university laboratory borrowing management.
Frontend (React/Electron) talks ONLY to this API — never to MongoDB directly.

## Quick start (Windows lab computer)

```powershell
# 1. Install MongoDB Community Server locally on 27017 and initialize the
#    single-node rs0 replica set (see docs/LOCAL_MONGO.md). Setup, borrowing
#    and returns use transactions and fail on a standalone mongod.
# 2. Install dependencies
cd server
npm install

# 3. Configure
Copy-Item .env.example .env
# edit .env → set JWT_SECRET (32+ random chars)

# 4. Dev run (local Mongo = primary DB, works with no internet)
npm run dev

# 5. First run: open the app and create the administrator on the one-time
#    setup screen. For headless installs, seed one directly instead:
npm run seed:admin -- --id EMP-0001 --email admin@labtrack.local --password "ChangeMe123!" --name "Lab Admin"
```

## Key design decisions

- **Local MongoDB is primary.** Every borrow/return commits locally first and
  marks the changed document `dirty`. The sync engine pushes dirty documents to
  `cloud-sync` in batches, then pulls remote changes per collection cursor.
  There is no `syncQueue`/outbox collection.
- **Cloud sync is separate from the desktop.** `server/` talks to the
  authenticated `cloud-sync` API; only `cloud-sync/` holds the Atlas URI. See
  `cloud-sync/README.md`.
- **Atomicity:** borrowing wraps the batch, one transaction per item, the unit
  claim and the inventory movement in one MongoDB transaction. `claimAvailable`
  (status AVAILABLE→BORROWED) prevents race double-borrows.
- **Individual (barcode-tracked) units only** — every line borrows exactly one unit by `unitId`.
- **Overdue is derived** (`expectedReturnAt < now && outstanding > 0`), never stored.
- **Returns are per item.** Each `BorrowingTransaction` is settled independently;
  the batch status is a derived rollup. No ID custody model.
- **Audit is append-only** — no update/delete endpoints.
- **Disabled accounts are fully locked out** — login returns 403
  `AUTH_ACCOUNT_DISABLED` and every authenticated request re-checks `active`.
  Admins cannot disable their own account or the last active admin.
- **First-run setup is a one-time bootstrap, not self-registration.** While the
  user collection is empty, `GET /api/auth/setup-status` reports
  `needsSetup: true` and the public, rate-limited `POST /api/auth/setup` creates
  the first ADMIN. A MongoDB transaction plus a `setup_locks` sentinel prevents
  two simultaneous requests from creating two bootstrap admins. Public
  `POST /api/auth/register` returns `SETUP_REQUIRED` while the database is empty,
  so a self-registration request can never become the first account.
- **Password reset is administrator-only.** An ADMIN uses
  `POST /api/users/:id/reset-password` with `{ newPassword }` to set a staff
  member's password; the action is audited as `USER_PASSWORD_RESET`. Admins
  cannot reset their own password through this route (they use change-password).
  There is no email/SMTP/self-service reset flow.
- **Self-registration is STAFF-only.** `POST /api/auth/register` always creates
  an active STAFF account and ignores any `role` in the body. Admin accounts are
  created by an ADMIN through `POST /api/users`, or by the first-run setup.
- **Barcode format: Code 128 over the unit's own code** (`EQ-####` equipment,
  `<category>-####` apparatus — `BA-0001`, `CA-0001`, `PA-0001`, `GL-0001`; legacy
  `APP-####` still resolves) validated by regex + multikey index. The apparatus
  prefix comes from `ApparatusCategory.codePrefix` and each prefix has its own
  counter. Catalog codes (`EQG-####`, `APPG-####`) identify a batch, not an object,
  so they are rejected on scan. Retired units are unborrowable but history is
  preserved.

## Implementation order

1. Project setup + DB connection  2. Models + indexes  3. Auth + RBAC
4. Equipment + units + barcode  5. Borrowing (transactional)  6. Returns (per item)
7. Audit + movements  8. Reports + Excel  9. Local-first sync metadata + cloud-sync
10. Tests  11. Electron packaging + Atlas config

## Recovery

- App crash → reboot, Mongo replays journal; dirty documents resume on the next sync tick.
- Internet loss → keep working locally; the sync engine retries automatically.
- Duplicate cloud push → LWW by `updatedAt`; the same `syncId` is upserted, never duplicated.
- No administrator? If the database is empty, open the app and use the one-time
  setup screen. If users already exist but no active ADMIN remains, run
  `npm run seed:admin` to seed/backfill an administrator.
