# Local MongoDB setup (Windows lab computer)

LabTrack treats local MongoDB as the primary database. The backend refuses to
boot without it (`ECONNREFUSED 127.0.0.1:27017` = mongod is not running), and
borrowing/returns need a **single-node replica set** for transactions.

## 1. Install MongoDB Community Server

Download from https://www.mongodb.com/try/download/community (Windows x64 MSI).
During setup: choose **Complete**, install **MongoDB as a Service** (data dir
default `C:\data\db`, or the versioned `data` folder), leave port `27017`.

Verify afterwards (new terminal):

```powershell
mongod --version
mongosh --eval "db.runCommand({hello:1})"
```

## 2. Enable a single-node replica set (required for transactions)

If installed as a service, add to `mongod.cfg`:

```yaml
replication:
  replSetName: rs0
```

then `net stop MongoDB; net start MongoDB`. Or run manually for testing:

```powershell
mongod --dbpath C:\data\db --replSet rs0 --bind_ip 127.0.0.1 --port 27017
```

Then initiate (one time, safe to re-run):

```powershell
cd server
npm run init:replset
```

Confirm in mongosh: `rs.status()` shows one member `127.0.0.1:27017` as PRIMARY.

## 3. Start the backend

```powershell
cd server
npm run dev
npm run seed:admin -- --username admin --password "ChangeMe123!"
```

If boot still fails, check: firewall on 27017, `LOCAL_MONGODB_URI` in `.env`
(default `mongodb://127.0.0.1:27017/labtrack`), and that no second mongod
holds the data files (delete `mongod.lock` only when no mongod is running).
