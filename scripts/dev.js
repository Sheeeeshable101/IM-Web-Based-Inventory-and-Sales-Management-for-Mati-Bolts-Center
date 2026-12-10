'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');
const sharedDir = path.join(rootDir, 'shared');
const viteBin = path.join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js');

const args = new Set(process.argv.slice(2));
const backendOnly = args.has('--backend');
const frontendOnly = args.has('--frontend');

if (backendOnly && frontendOnly) {
  console.error('Use either --backend or --frontend, or omit both to start both services.');
  process.exit(1);
}

const runBackend = !frontendOnly;
const runFrontend = !backendOnly;

function ensureExists(targetPath, message) {
  if (!fs.existsSync(targetPath)) {
    console.error(message);
    process.exit(1);
  }
}

ensureExists(
  path.join(sharedDir, 'node_modules'),
  'Shared dependencies are missing. Run "npm run install:all" from the repository root first.'
);

if (runBackend) {
  ensureExists(
    path.join(backendDir, 'node_modules'),
    'Backend dependencies are missing. Run "npm run install:all" from the repository root first.'
  );
  ensureExists(
    path.join(backendDir, '.env'),
    'Missing backend/.env. Copy backend/.env.example to backend/.env and configure your environment variables.'
  );
}

if (runFrontend) {
  ensureExists(
    viteBin,
    'Frontend dependencies are missing. Run "npm run install:all" from the repository root first.'
  );
}

const services = [];
if (runBackend) {
  services.push({
    name: 'backend',
    color: '\x1b[36m',
    args: ['--watch', 'src/server.js'],
    cwd: backendDir
  });
}
if (runFrontend) {
  services.push({
    name: 'frontend',
    color: '\x1b[35m',
    args: [viteBin, '--host', '127.0.0.1'],
    cwd: frontendDir
  });
}

const singleService = services.length === 1;
const useColor = Boolean(process.stdout.isTTY);
const resetColor = '\x1b[0m';
const children = new Map();
let shuttingDown = false;
let finalExitCode = 0;

function formatPrefix(service) {
  return useColor ? `${service.color}[${service.name}]${resetColor} ` : `[${service.name}] `;
}

function pipePrefixed(stream, target, prefix) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${prefix}${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${prefix}${buffer}\n`);
      buffer = '';
    }
  });
}

function terminateProcessTree(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true
    });
    const fallbackKill = () => {
      try {
        child.kill();
      } catch {
        // Ignore if already exited.
      }
    };
    killer.on('error', fallbackKill);
    killer.on('exit', (code) => {
      if (code !== 0) fallbackKill();
    });
    return;
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // Ignore if already exited.
  }
}

function maybeExit() {
  if (children.size === 0) {
    process.exit(finalExitCode);
  }
}

function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;
  finalExitCode = exitCode;

  for (const child of children.values()) {
    terminateProcessTree(child);
  }

  if (children.size === 0) {
    process.exit(finalExitCode);
  }

  const forceTimer = setTimeout(() => {
    process.exit(finalExitCode);
  }, 3000);
  forceTimer.unref();
}

for (const service of services) {
  const env = { ...process.env };
  if (useColor && env.FORCE_COLOR === undefined) {
    env.FORCE_COLOR = '1';
  }

  const child = spawn(process.execPath, service.args, {
    cwd: service.cwd,
    env,
    stdio: singleService ? 'inherit' : ['ignore', 'pipe', 'pipe']
  });

  children.set(service.name, child);

  if (!singleService) {
    const prefix = formatPrefix(service);
    pipePrefixed(child.stdout, process.stdout, prefix);
    pipePrefixed(child.stderr, process.stderr, prefix);
  }

  child.on('error', (error) => {
    console.error(`[${service.name}] Failed to start: ${error.message}`);
    children.delete(service.name);
    shutdown(1);
  });

  child.on('exit', (code, signal) => {
    children.delete(service.name);
    if (shuttingDown) {
      maybeExit();
      return;
    }
    const reason = signal ? `signal ${signal}` : `code ${code ?? 0}`;
    if (!singleService) {
      console.error(`[dev] ${service.name} exited with ${reason}. Stopping remaining services...`);
    }
    shutdown(code && code !== 0 ? code : 1);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
