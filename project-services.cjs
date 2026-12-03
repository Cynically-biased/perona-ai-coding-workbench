const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const net = require('node:net');

const run = promisify(execFile);
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

function validate(profile) {
  const { kind, target, url, python = '' } = profile;
  const parsed = typeof url === 'string' && url.length <= 2048 && URL.parse(url);
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || !loopback.has(parsed.hostname)
      || parsed.username || parsed.password) throw new Error('Enter a local HTTP or HTTPS preview URL.');
  if (!['django', 'fastapi', 'custom'].includes(kind) || typeof target !== 'string'
      || !target.trim() || target.length > 2000 || /[\0\r\n]/.test(target)) {
    throw new Error('Enter the service entry point or start command.');
  }
  if (kind === 'fastapi' && !/^[\w.]+:[\w.]+$/.test(target.trim())) {
    throw new Error('Enter a FastAPI entry point such as main:app.');
  }
  if (kind !== 'custom' && parsed.protocol !== 'http:') {
    throw new Error('Django and FastAPI presets use HTTP. Use a custom command for HTTPS.');
  }
  if (typeof python !== 'string' || python.length > 1024 || /[\0\r\n]/.test(python)) {
    throw new Error('Enter a valid Python executable path.');
  }
  return { kind, target: target.trim(), url: parsed.href, python: kind === 'custom' ? '' : python.trim() };
}

function portOpen(url) {
  const parsed = new URL(url);
  return new Promise(resolve => {
    const socket = net.createConnection({
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80))
    });
    function finish(open) {
      socket.destroy();
      resolve(open);
    }
    socket.setTimeout(500, () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('connect', () => finish(true));
  });
}

function createProjectServices(root, environment, gitBash) {
  const jobs = new Map();
  const mutations = new Set();
  const file = id => path.join(root, id + '.json');

  async function profileFor(project) {
    try {
      return JSON.parse(await fs.readFile(file(project.id), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (existsSync(path.join(project.folder, 'manage.py'))) return {
        kind: 'django', target: 'manage.py', url: 'http://127.0.0.1:8000/', python: ''
      };
      return { kind: 'custom', target: '', url: 'http://127.0.0.1:8000/', python: '' };
    }
  }

  async function save(id, profile) {
    await fs.mkdir(root, { recursive: true });
    const temp = path.join(root, randomUUID() + '.tmp');
    try {
      await fs.writeFile(temp, JSON.stringify(profile));
      await fs.rename(temp, file(id));
    } finally { await fs.rm(temp, { force: true }); }
  }

  async function launch(project, profile) {
    const env = await environment();
    if (profile.kind === 'custom') {
      const bash = gitBash();
      if (!bash) throw new Error('Git Bash is required to run a custom command.');
      env.PATH = [path.join(path.dirname(path.dirname(bash)), 'usr', 'bin'), env.PATH].join(path.delimiter);
      return { command: bash, args: ['--noprofile', '--norc', '-c', profile.target], env };
    }
    const localPython = ['.venv', 'venv'].map(name => path.join(project.folder, name, 'Scripts', 'python.exe'))
      .find(existsSync);
    const command = profile.python ? path.resolve(project.folder, profile.python) : localPython || 'python.exe';
    env.PYTHONUNBUFFERED = '1';
    const url = new URL(profile.url);
    const host = url.hostname === 'localhost' ? '127.0.0.1' : url.hostname.replace(/^\[|\]$/g, '');
    const port = url.port || (url.protocol === 'https:' ? '443' : '80');
    if (profile.kind === 'fastapi') {
      return { command, env, args: ['-m', 'uvicorn', profile.target, '--host', host, '--port', port] };
    }
    const entry = path.resolve(project.folder, profile.target);
    const relative = path.relative(project.folder, entry);
    if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)
        || !existsSync(entry)) throw new Error('Choose a Django manage.py file inside the project.');
    const args = [entry, 'runserver', (host.includes(':') ? '[' + host + ']' : host) + ':' + port, '--noreload'];
    return { command, args, env };
  }

  function output(job, text) {
    job.log = (job.log + text).slice(-60000);
    const missing = job.log.match(/(?:No module named|Couldn't import Django|Cannot find (?:module|package))\s*['"]?([\w@./-]+)?/i);
    if (missing) {
      const name = /Couldn't import Django/i.test(missing[0]) ? 'django' : missing[1];
      if (name && !name.startsWith('.') && !name.startsWith('/')) job.message = 'Missing dependency: ' + name
        + '. Install the project dependencies in the project terminal, then start again.';
    }
  }

  async function watch(job) {
    const waiting = 'The preview port has not opened. Check the URL and service logs.';
    for (let attempt = 0; !job.stopping && ['starting', 'running'].includes(job.state); attempt++) {
      if (await portOpen(job.url)) {
        if (job.state !== 'stopped' && !job.stopping) {
          job.state = 'ready';
          if (job.message === waiting) job.message = '';
        }
        return;
      }
      if (attempt === 59 && job.state === 'starting') {
        job.state = 'running';
        job.message ||= waiting;
      }
      await new Promise(resolve => {
        setTimeout(resolve, attempt < 59 ? 500 : 2000).unref();
      });
    }
  }

  async function start(project, profile) {
    if (await portOpen(profile.url)) throw new Error('The preview port is already in use. Stop that server or choose another port.');
    const { command, args, env } = await launch(project, profile);
    const child = spawn(command, args, { cwd: project.folder, env, windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'] });
    const job = { child, url: profile.url, state: 'starting', log: '', message: '', token: randomUUID() };
    jobs.set(project.id, job);
    child.stdout.setEncoding('utf8').on('data', data => output(job, data));
    child.stderr.setEncoding('utf8').on('data', data => output(job, data));
    child.once('close', code => {
      job.state = 'stopped';
      if (code && !job.message && !job.stopping) job.message = 'Service exited with code ' + code + '. See the logs.';
    });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', error => {
        job.state = 'stopped';
        job.message = error.code === 'ENOENT' && profile.kind !== 'custom'
          ? 'Python was not found. Install Python or enter your project’s Python executable path.'
          : error.message;
        reject(new Error(job.message));
      });
    });
    void watch(job);
  }

  async function stop(id) {
    const job = jobs.get(id);
    if (!job || job.state === 'stopped') return;
    if (job.stopping) return job.stopping;
    job.stopping = (async () => {
      const closed = new Promise(resolve => job.child.once('close', resolve));
      try {
        await run(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(job.child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
        const timeout = AbortSignal.timeout(5000);
        await Promise.race([closed, new Promise((_, reject) => timeout.addEventListener('abort',
          () => reject(new Error('The service did not stop in time.')), { once: true }))]);
      } catch (error) {
        if (job.state !== 'stopped') throw error;
      } finally { job.stopping = undefined; }
    })();
    return job.stopping;
  }

  return {
    async read(project) {
      const profile = await profileFor(project);
      const job = jobs.get(project.id);
      return { profile, state: job?.state || 'stopped', log: job?.log || '', message: job?.message || '',
        token: job?.token, url: job?.url };
    },
    async control(project, action, settings) {
      if (!['save', 'start', 'restart', 'stop'].includes(action)) throw new Error('Unknown service action.');
      if (mutations.has(project.id)) throw new Error('A service operation is already running.');
      mutations.add(project.id);
      try {
        if (action === 'stop') return await stop(project.id);
        const profile = validate(settings);
        if (action === 'start' && jobs.get(project.id)?.state !== undefined
            && jobs.get(project.id).state !== 'stopped') throw new Error('This project service is already running.');
        await save(project.id, profile);
        if (action === 'restart') await stop(project.id);
        if (action !== 'save') await start(project, profile);
      } finally { mutations.delete(project.id); }
    },
    stop,
    get active() { return mutations.size > 0 || [...jobs.values()].some(job => job.state !== 'stopped'); },
    stopAll: () => Promise.allSettled([...jobs.keys()].map(stop))
  };
}

module.exports = { createProjectServices };
