const { spawn } = require('node:child_process');

function createPythonDebugger() {
  const sessions = new Map();

  function request(job, command, args = {}) {
    const seq = ++job.seq;
    const message = Buffer.from(JSON.stringify({ seq, type: 'request', command, arguments: args }));
    return new Promise((resolve, reject) => {
      if (job.closed) return reject(new Error('The debugger has exited.'));
      const timeout = setTimeout(() => {
        job.pending.delete(seq);
        reject(new Error('The debugger did not respond to ' + command + '.'));
      }, 12000);
      job.pending.set(seq, { resolve, reject, timeout });
      job.child.stdin.write('Content-Length: ' + message.length + '\r\n\r\n');
      job.child.stdin.write(message);
    });
  }

  function log(job, text) {
    job.output = (job.output + text).slice(-60000);
  }

  async function inspect(job, threadId) {
    job.threadId = threadId;
    job.state = 'paused';
    const inspection = ++job.inspection;
    const stack = await request(job, 'stackTrace', { threadId, levels: 20 });
    const frames = stack.stackFrames;
    const scopes = frames.length ? (await request(job, 'scopes', { frameId: frames[0].id })).scopes : [];
    const scope = scopes.find(item => item.presentationHint === 'locals' || item.name === 'Locals');
    const locals = scope ? (await request(job, 'variables', {
      variablesReference: scope.variablesReference, count: 100
    })).variables : [];
    if (inspection === job.inspection && job.state === 'paused') {
      job.frames = frames;
      job.locals = locals.slice(0, 100);
    }
  }

  function message(job, data) {
    if (data.type === 'response') {
      const entry = job.pending.get(data.request_seq);
      if (!entry) return;
      clearTimeout(entry.timeout);
      job.pending.delete(data.request_seq);
      if (data.success) entry.resolve(data.body || {});
      else entry.reject(new Error(data.message || data.command + ' failed.'));
    } else if (data.event === 'initialized') job.initialized();
    else if (data.event === 'stopped') {
      inspect(job, data.body.threadId).catch(error => log(job, error.message + '\n'));
    } else if (data.event === 'output') log(job, data.body.output);
    else if (data.event === 'terminated') {
      job.state = 'stopped';
      job.inspection++;
      stopJob(job).catch(error => log(job, error.message + '\n'));
    }
  }

  function attach(job) {
    let buffer = Buffer.alloc(0);
    job.child.stdin.on('error', () => {});
    job.child.stdout.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        while (buffer.length) {
          const separator = buffer.indexOf('\r\n\r\n');
          if (separator < 0 && buffer.length < 8192) break;
          const header = /^Content-Length: (\d+)/im.exec(buffer.subarray(0, separator).toString());
          const length = Number(header?.[1]);
          if (!Number.isSafeInteger(length) || length < 1 || length > 16 * 1024 * 1024) {
            throw new Error('Invalid response from Python debugger.');
          }
          if (buffer.length < separator + 4 + length) break;
          message(job, JSON.parse(buffer.subarray(separator + 4, separator + 4 + length)));
          buffer = buffer.subarray(separator + 4 + length);
        }
      } catch (error) {
        log(job, error.message);
        job.child.kill();
      }
    });
    job.child.stderr.setEncoding('utf8').on('data', text => log(job, text));
    job.child.once('error', error => log(job, error.message));
    job.child.once('close', () => {
      job.closed = true;
      job.state = 'stopped';
      job.finish();
      for (const entry of job.pending.values()) {
        clearTimeout(entry.timeout);
        entry.reject(new Error(job.output.trim() || 'The Python debugger exited.'));
      }
      job.pending.clear();
    });
  }

  async function start(project, config, file, lines) {
    const previous = sessions.get(project.id);
    if (previous && !previous.closed) {
      if (previous.state !== 'stopped') throw new Error('Stop the current debug session first.');
      await stopJob(previous);
    }
    const { executable, env } = config;
    const child = spawn(executable, ['-m', 'debugpy.adapter'], {
      cwd: project.folder, env, windowsHide: true
    });
    let initialized;
    const ready = new Promise(resolve => { initialized = resolve; });
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    const job = { child, initialized, pending: new Map(), seq: 0, inspection: 0,
      finish, finished, frames: [], locals: [], state: 'starting', output: '' };
    sessions.set(project.id, job);
    attach(job);
    let initializationTimeout;
    try {
      await request(job, 'initialize', { adapterID: 'debugpy', clientID: 'perona',
        linesStartAt1: true, columnsStartAt1: true, pathFormat: 'path', supportsVariableType: true });
      const launch = request(job, 'launch', { program: file, cwd: project.folder,
        console: 'internalConsole', redirectOutput: true, justMyCode: true, stopOnEntry: !lines.length });
      const timeout = new Promise((_, reject) => {
        initializationTimeout = setTimeout(() => reject(new Error('The Python debugger did not initialize.')), 12000);
      });
      await Promise.race([ready, launch, timeout]);
      await request(job, 'setBreakpoints', { source: { path: file }, breakpoints: lines.map(line => ({ line })) });
      await request(job, 'configurationDone');
      await launch;
      if (job.state === 'starting') job.state = 'running';
    } catch (error) {
      job.child.kill();
      job.state = 'stopped';
      const missing = /No module named ['"]?debugpy/.test(job.output + error.message);
      throw new Error(missing ? 'Missing debugpy. Install it in the selected Python environment, then retry.' : error.message);
    } finally { clearTimeout(initializationTimeout); }
  }

  async function stopJob(job) {
    if (!job || job.closed) return;
    if (!job.stopping) job.stopping = request(job, 'disconnect', { terminateDebuggee: true })
      .catch(error => { if (!job.closed) throw error; })
      .finally(async () => {
        if (!job.closed) job.child.kill();
        await job.finished;
      });
    return job.stopping;
  }

  function stop(id) {
    return stopJob(sessions.get(id));
  }

  async function control(id, action) {
    if (action === 'stop') return stop(id);
    const job = sessions.get(id);
    if (!job || job.state !== 'paused' || !['continue', 'next', 'stepIn', 'stepOut'].includes(action)) {
      throw new Error('Pause at a breakpoint before stepping.');
    }
    const threadId = job.threadId;
    job.state = 'running';
    job.inspection++;
    try { await request(job, action, { threadId }); }
    catch (error) { if (!job.closed && job.state === 'running') job.state = 'paused'; throw error; }
  }

  return {
    start, stop, control,
    stopAll: async () => Promise.allSettled([...sessions.keys()].map(stop)),
    get active() { return [...sessions.values()].some(job => !job.closed); },
    read(id) {
      const job = sessions.get(id);
      return { state: job?.state || 'stopped', output: job?.output || '',
        frames: job?.state === 'paused' ? job.frames : [], locals: job?.state === 'paused' ? job.locals : [] };
    }
  };
}
module.exports = { createPythonDebugger };
