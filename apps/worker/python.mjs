// Runs Python with the given arguments. macOS and many Linux systems only have `python3`,
// while Windows usually only has `python`, so use whichever one works.
import { spawn, spawnSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';

const names = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
const python = names.find((name) => spawnSync(name, ['--version']).status === 0);

if (!python) {
  console.error(
    'Python was not found. Install Python 3.12+ from https://www.python.org/downloads/',
  );
  process.exit(1);
}

const child = spawn(python, process.argv.slice(2), { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code) => process.exit(code ?? 1));
