# Bundled MongoDB binary

The packaged app starts its own `mongod`, bound to `127.0.0.1` on a private port.
Put the binary for your target platform here before packaging:

- **Linux**: `resources/mongod/linux-x64/mongod`
- **Windows**: `resources/mongod/win32-x64/mongod.exe`
- **macOS**: `resources/mongod/darwin-x64/mongod` (or `darwin-arm64`)

### Getting the binary:

#### Windows
Run from `client/` in PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-mongod.ps1
```

#### Linux
Download MongoDB Community Server from https://www.mongodb.com/try/download/community, extract `bin/mongod`, make it executable (`chmod +x mongod`), and place it at:
`resources/mongod/linux-x64/mongod`

The app also accepts the `LABTRACK_MONGOD_PATH` environment variable for development.

