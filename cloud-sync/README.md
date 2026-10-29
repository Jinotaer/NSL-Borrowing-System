# LabTrack Cloud Sync

Authenticated push/pull gateway between each LabTrack desktop and the central
MongoDB Atlas database. The desktop never receives the Atlas connection string.

## Data flow

```
LabTrack desktop
  local MongoDB (offline source of truth)
        │  IPC / loopback API
        ▼
  server sync engine  ── HTTPS + device JWT ──▶  cloud-sync  ──▶  Atlas
```

- The desktop keeps working when Atlas or this service is offline.
- `server/` pushes dirty documents and pulls changes newer than its cursors.
- `cloud-sync/` owns the Atlas URI, validates the device token, applies
  last-write-wins, and stamps `serverUpdatedAt` with Atlas `$$NOW`.
- The wire identity is `syncId`; the local Mongo `_id` is never sent.

## Setup

```powershell
cd cloud-sync
npm install
Copy-Item .env.example .env
```

Fill `.env`:

| Variable | Meaning |
| --- | --- |
| `MONGODB_URI` | Atlas URI, including the LabTrack database name |
| `SYNC_JWT_SECRET` | 32+ random characters; signs device tokens |
| `DNS_SERVERS` | Optional comma-separated resolvers when `mongodb+srv` SRV lookup fails |
| `PORT` | API port, default `5100` |

Never commit `.env`. The repository ignores it.

```powershell
npm run ensure-indexes
npm run dev
```

The health endpoint is public; sync endpoints require a device token:

```powershell
Invoke-RestMethod http://127.0.0.1:5100/health
```

## Enroll a desktop

```powershell
npm run enroll -- --device-id LAB-DESKTOP-01 --name "Front desk"
```

Add `--backup` to also grant the one-way backup scope. That device can push
`users` and `auditlogs` to `/api/backup`, but never pull them back. Password
hashes are stripped server-side.

The command prints the device token once. Put it in:

- **Packaged desktop:** Sync Center → Cloud target. The token is encrypted with
  Electron `safeStorage` and never exposed to the renderer.
- **Development server:** `server/.env`:

```dotenv
CLOUD_SYNC_URL=http://127.0.0.1:5100
CLOUD_SYNC_TOKEN=<token>
SYNC_ENABLED=true
```

Revoke a lost device:

```powershell
npm run enroll -- --revoke --device-id LAB-DESKTOP-01
```

## Production

- Deploy `cloud-sync` behind HTTPS; the desktop URL is the API origin, never
  the Atlas URI.
- Allow only the deployed service's IP in Atlas Network Access.
- Keep `SYNC_JWT_SECRET` stable; rotating it invalidates every device token.
- Rotating the Atlas database password requires only a `.env` update and a
  restart of this service.
- Back up Atlas separately; LabTrack does not back up the cloud database.

## Collections

Replicated: `equipment`, `apparatus`, `apparatuscategories`, `borrowbatches`,
`borrowingtransactions`, `returnrecords`, `inventorymovements`,
`conditionlogs`.

Cloud bookkeeping: `sync_devices`, `syncstate`, `synccursors`,
`syncconflicts`.

Users, audit logs, and settings stay local in this version.
