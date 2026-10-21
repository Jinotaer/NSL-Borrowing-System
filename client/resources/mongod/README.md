# Bundled MongoDB binary

The packaged app starts its own `mongod`, bound to `127.0.0.1` on a private port.
Put the binary here before running `npm run electron:pack`:

```
resources/mongod/win32-x64/mongod.exe
resources/mongod/darwin-x64/mongod
resources/mongod/darwin-arm64/mongod
resources/mongod/linux-x64/mongod
```

Windows helper (run from `client/`):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-mongod.ps1
```

The app also accepts `LABTRACK_MONGOD_PATH` for development or an alternative
deployment. If no bundled binary exists and that variable is unset, the packaged
app refuses to start rather than silently connecting to an unrelated database.
