import { spawn } from 'node:child_process';
import net from 'node:net';

const children = [];
const apiPort = Number(process.env.ZENO_API_PORT || 8787);
const clientPort = 5173;

function isListening(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.setTimeout(700, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

if (await isListening(apiPort)) {
  console.log(`zeno-api already listening on http://127.0.0.1:${apiPort}`);
} else {
  children.push(spawn(process.execPath, ['server/index.js'], {
    stdio: 'inherit',
    env: { ...process.env, ZENO_API_PORT: String(apiPort) },
  }));
}

if (await isListening(clientPort)) {
  console.log(`vite already listening on http://127.0.0.1:${clientPort}`);
} else {
  children.push(spawn('npm', ['run', 'dev:client', '--', '--host', '0.0.0.0', '--port', String(clientPort)], {
    stdio: 'inherit',
    shell: true,
  }));
}

function stopAll(signal = 'SIGTERM') {
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
}

for (const child of children) {
  child.on('exit', (code) => {
    if (code && code !== 0) {
      stopAll();
      process.exit(code);
    }
  });
}

process.on('SIGINT', () => {
  stopAll('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  stopAll('SIGTERM');
  process.exit(0);
});
