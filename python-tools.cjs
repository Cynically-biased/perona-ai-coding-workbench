const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { createPythonDebugger } = require('./python-debug.cjs');

const run = promisify(execFile);
const analyzer = String.raw`
import ast, json, keyword, os, sys, tokenize
data = json.load(sys.stdin)
source = data["source"]
offset = data["column"] - 1
# Monaco columns count UTF-16 code units, while Python counts code points.
line_text = (source.split("\n") + [""])[data["line"] - 1]
column = len(line_text.encode("utf-16-le")[:offset * 2].decode("utf-16-le", errors="ignore"))
action = data["action"]
if action == "diagnostics":
    try:
        ast.parse(source, filename=data["file"])
        result = []
    except SyntaxError as error:
        result = [{"line": error.lineno or 1, "column": error.offset or 1, "message": error.msg}]
else:
    import jedi
    script = jedi.Script(code=source, path=data["file"], project=jedi.Project(os.getcwd()))
    if action == "rename":
        name = data["newName"]
        if not name.isidentifier() or keyword.iskeyword(name):
            raise ValueError("Choose a valid Python identifier.")
        changed = script.rename(data["line"], column, new_name=name).get_changed_files()
        result = []
        for file, edit in changed.items():
            if os.path.normcase(os.path.abspath(file)) == os.path.normcase(os.path.abspath(data["file"])):
                old = source
            else:
                with tokenize.open(file) as original:
                    old = original.read(2 * 1024 * 1024 + 1)
            result.append({"path": str(file), "old": old, "text": edit.get_new_code()})
    elif action == "complete":
        result = [{"name": item.name, "suffix": item.complete, "type": item.type, "detail": item.description}
                  for item in script.complete(data["line"], column)[:100]]
    else:
        matches = (script.infer(data["line"], column) if action == "hover"
                   else script.get_references(data["line"], column, include_builtins=False) if action == "references"
                   else script.goto(data["line"], column, follow_imports=True))
        result = [{"name": item.name, "path": str(item.module_path or ""), "line": item.line,
                   "column": item.column, "detail": item.description,
                   "doc": item.docstring(raw=True)[:3500] if action == "hover" else ""}
                  for item in matches[:100]]
print(json.dumps(result))
`;

function isWithin(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
    && !relative.split(path.sep).some(part => part.toLowerCase() === '.git');
}

async function sourceFile(project, filename) {
  if (typeof filename !== 'string' || path.isAbsolute(filename) || /[:\0]/.test(filename)
      || filename.split(/[\\/]/).includes('..') || !/\.pyw?$/i.test(filename)) {
    throw new Error('Choose a Python file inside the project.');
  }
  const root = await fs.realpath(project.folder);
  const target = await fs.realpath(path.join(root, filename));
  if (!isWithin(root, target) || !(await fs.stat(target)).isFile()) throw new Error('Choose a Python file inside the project.');
  return target;
}

function createPythonTools(root, environment) {
  const settings = project => path.join(root, project.id + '.json');
  const debug = createPythonDebugger();

  async function preference(project) {
    try { return JSON.parse(await fs.readFile(settings(project), 'utf8')).executable; }
    catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
  }

  async function command(project, profileOverride = '') {
    const env = await environment();
    const selected = await preference(project);
    const local = ['.venv', 'venv'].map(name => path.join(project.folder, name, 'Scripts', 'python.exe')).find(existsSync);
    const executable = selected || (profileOverride && path.resolve(project.folder, profileOverride)) || local || 'python.exe';
    env.PYTHONUNBUFFERED = '1';
    return { executable, env, selected };
  }

  async function invoke(project, args, { input, timeout = 12000, name, current } = {}) {
    const { executable, env } = current || await command(project);
    const operation = run(executable, args, { cwd: project.folder, env, windowsHide: true,
      encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 });
    if (input !== undefined) {
      operation.child.stdin.on('error', () => {});
      operation.child.stdin.end(input);
    }
    try { return await operation; }
    catch (error) {
      if (error.code === 'ENOENT' || error.code === 9009) throw new Error('Python was not found. Choose an installed Python interpreter.');
      const missing = (error.stderr || '').match(/No module named ['"]?([\w.-]+)/);
      if (missing && name) throw new Error('Missing ' + missing[1] + '. Install ' + name
        + ' in the selected Python environment, then retry.');
      throw error;
    }
  }

  async function interpreter(project) {
    const current = await command(project);
    try {
      const { stdout } = await invoke(project, ['-c', 'import sys; print(sys.executable); print(sys.version.split()[0])'], { current });
      const [executable, version] = stdout.trim().split(/\r?\n/);
      return { selected: current.selected, executable, version };
    } catch (error) {
      return { selected: current.selected, executable: current.executable, error: error.message };
    }
  }

  async function setInterpreter(project, value) {
    if (typeof value !== 'string' || value.length > 1024 || /[\0\r\n]/.test(value)) throw new Error('Choose a Python executable.');
    const executable = value.trim() ? path.resolve(project.folder, value.trim()) : '';
    if (executable) {
      if (!/^python(?:w|[\d.]+)?\.exe$/i.test(path.basename(executable))) throw new Error('Choose a python.exe interpreter.');
      const { env } = await command(project);
      await invoke(project, ['-c', 'import sys; print(sys.version)'], { current: { executable, env } });
    }
    await fs.mkdir(root, { recursive: true });
    const temp = path.join(root, randomUUID() + '.tmp');
    try {
      await fs.writeFile(temp, JSON.stringify({ executable }));
      await fs.rename(temp, settings(project));
    } finally { await fs.rm(temp, { force: true }); }
    return interpreter(project);
  }

  async function analyze(project, data) {
    if (!data || !['complete', 'diagnostics', 'definition', 'hover', 'references', 'rename'].includes(data.action)
        || typeof data.source !== 'string' || data.source.length > 2 * 1024 * 1024
        || !Number.isInteger(data.line) || !Number.isInteger(data.column) || data.line < 1 || data.column < 1
        || data.line > data.source.split('\n').length
        || (data.action === 'rename' && (typeof data.newName !== 'string' || data.newName.length > 200))) return [];
    const file = await sourceFile(project, data.file);
    const { stdout } = await invoke(project, ['-c', analyzer], { input: JSON.stringify({ ...data, file }), name: 'jedi' });
    const result = JSON.parse(stdout);
    if (!['definition', 'references', 'rename'].includes(data.action)) return result;
    const root = await fs.realpath(project.folder);
    const locations = [];
    for (const entry of result) {
      const target = path.isAbsolute(entry.path) && await fs.realpath(entry.path).catch(() => '');
      if (!target || !isWithin(root, target)) {
        if (data.action === 'rename') throw new Error('This rename would affect a file outside the project.');
        continue;
      }
      if (entry.line || data.action === 'rename') locations.push({
        ...entry, path: path.relative(root, target).split(path.sep).join('/')
      });
    }
    return locations;
  }

  const runningTests = new Set();
  async function tests(project, action, selector) {
    if (!['discover', 'run'].includes(action) || typeof selector !== 'string' || selector.length > 1500
        || /[\r\n\0]/.test(selector)) throw new Error('Choose a test to run.');
    if (selector) await sourceFile(project, selector.split('::')[0]);
    if (runningTests.has(project.id)) throw new Error('Tests are already running in this project.');
    runningTests.add(project.id);
    try {
      const args = ['-m', 'pytest', '-q', ...(action === 'discover' ? ['--collect-only'] : []), '--'];
      if (selector) args.push(selector);
      try {
        const { stdout, stderr } = await invoke(project, args, { timeout: 180000, name: 'pytest' });
        return { output: stdout + stderr, tests: action === 'discover'
          ? stdout.split(/\r?\n/).filter(line => /^[^\s].*\.py::/.test(line)) : [], code: 0 };
      } catch (error) {
        if (!Number.isInteger(error.code) || error.killed) throw error;
        return { output: (error.stdout || '') + (error.stderr || ''), tests: [], code: error.code };
      }
    } finally { runningTests.delete(project.id); }
  }

  return { command, interpreter, setInterpreter, analyze, tests, debug, sourceFile };
}
module.exports = { createPythonTools };
