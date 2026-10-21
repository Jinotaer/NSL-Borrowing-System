// Keep the file: dependency's compiled output in sync with ../server/dist.
// npm copies a file: dependency once, at install time; without this step a
// packaged app would run yesterday's backend.
const fs = require('fs');
const path = require('path');

const source = path.resolve(__dirname, '..', '..', 'server', 'dist');
const target = path.resolve(__dirname, '..', 'node_modules', 'labtrack-server', 'dist');

if (!fs.existsSync(source)) {
  console.error(`Server build not found at ${source}`);
  process.exit(1);
}

// npm links a file: dependency as a junction on Windows. In that case target
// already resolves to source, and removing it would delete the server build.
if (fs.existsSync(target)) {
  const realSource = fs.realpathSync(source);
  const realTarget = fs.realpathSync(target);
  if (realSource === realTarget) {
    console.log(`Server build is already linked at ${target}`);
    process.exit(0);
  }
  fs.rmSync(target, { recursive: true, force: true });
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true });
console.log(`Copied server build to ${target}`);
