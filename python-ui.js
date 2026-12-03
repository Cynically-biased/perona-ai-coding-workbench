const pythonDialog = document.getElementById('python-dialog');
const pythonElement = name => document.getElementById('python-' + name);
const pythonDebugButtons = [...pythonDialog.querySelectorAll('[data-python-debug]')];
const pythonDiagnosticJobs = new WeakMap();
let pythonSession;
let pythonBusy = false;
let pythonDebugReading = false;
let lastPythonDebug;
let pythonProvidersRegistered = false;

function pythonModelSession(model) {
  return model.uri.scheme === 'perona-file' ? sessions.get(model.uri.authority) : undefined;
}

async function pythonModelRequest(model, position, action, extra = {}) {
  const session = pythonModelSession(model);
  if (!session) return [];
  try {
    return await window.desk.analyzePython(session.id, {
      action, file: model.uri.path.slice(1), source: model.getValue(),
      line: position.lineNumber, column: position.column, ...extra
    });
  } catch (error) {
    if (/Missing jedi/i.test(readableError(error))) updateEditor(session.view, readableError(error));
    if (action === 'rename') throw error;
    return [];
  }
}

function queuePythonDiagnostics(session, file) {
  const model = file?.model;
  if (!model || model.getLanguageId() !== 'python') return;
  clearTimeout(pythonDiagnosticJobs.get(model));
  const version = model.getVersionId();
  pythonDiagnosticJobs.set(model, setTimeout(async () => {
    if (model.isDisposed() || model.getVersionId() !== version) return;
    const diagnostics = await pythonModelRequest(model, { lineNumber: 1, column: 1 }, 'diagnostics');
    if (model.isDisposed() || model.getVersionId() !== version || sessions.get(session.id) !== session) return;
    monaco.editor.setModelMarkers(model, 'python', diagnostics.map(issue => {
      const line = Math.min(model.getLineCount(), Math.max(1, issue.line));
      const column = Math.min(model.getLineMaxColumn(line), Math.max(1, issue.column));
      return { severity: monaco.MarkerSeverity.Error, message: issue.message,
        startLineNumber: line, startColumn: column, endLineNumber: line, endColumn: column + 1 };
    }));
  }, 450));
}

function registerPythonProviders() {
  if (pythonProvidersRegistered) return;
  pythonProvidersRegistered = true;
  const location = (model, item) => {
    const column = (item.column ?? 0) + 1;
    return { uri: model.uri.with({ path: '/' + item.path }),
      range: new monaco.Range(item.line, column, item.line, column + item.name.length) };
  };
  monaco.languages.registerCompletionItemProvider('python', {
    triggerCharacters: ['.'],
    async provideCompletionItems(model, position, _context, cancel) {
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
      const result = await pythonModelRequest(model, position, 'complete');
      if (cancel.isCancellationRequested) return { suggestions: [] };
      return { suggestions: result.map(item => ({
        label: item.name, insertText: item.name, range, detail: item.detail,
        kind: ({ function: monaco.languages.CompletionItemKind.Function, class: monaco.languages.CompletionItemKind.Class,
          module: monaco.languages.CompletionItemKind.Module })[item.type] ?? monaco.languages.CompletionItemKind.Variable
      })) };
    }
  });
  monaco.languages.registerHoverProvider('python', {
    async provideHover(model, position, cancel) {
      const result = await pythonModelRequest(model, position, 'hover');
      if (cancel.isCancellationRequested || !result.length) return null;
      const item = result[0];
      return { contents: [{ value: '\x60\x60\x60python\n' + item.detail.replaceAll('\x60', '') + '\n\x60\x60\x60' },
        { value: item.doc.replace(/[<>]/g, ''), isTrusted: false }] };
    }
  });
  monaco.languages.registerDefinitionProvider('python', {
    async provideDefinition(model, position, cancel) {
      const result = await pythonModelRequest(model, position, 'definition');
      return cancel.isCancellationRequested ? [] : result.map(item => location(model, item));
    }
  });
  monaco.languages.registerReferenceProvider('python', {
    async provideReferences(model, position, _context, cancel) {
      const result = await pythonModelRequest(model, position, 'references');
      return cancel.isCancellationRequested ? [] : result.map(item => location(model, item));
    }
  });
  monaco.languages.registerRenameProvider('python', {
    resolveRenameLocation(model, position) {
      const word = model.getWordAtPosition(position);
      return word ? { text: word.word,
        range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn) }
        : { rejectReason: 'Choose a Python symbol.' };
    },
    async provideRenameEdits(model, position, newName, cancel) {
      const session = pythonModelSession(model);
      if (!session) return { edits: [] };
      try {
        const changes = await pythonModelRequest(model, position, 'rename', { newName });
        const edits = [];
        for (const change of changes) {
          if (cancel.isCancellationRequested) return { edits: [] };
          let file = session.view.files.get(change.path);
          if (!file) {
            const preview = await window.desk.preview(session.id, change.path);
            file = session.view.files.get(change.path) || await cacheFilePreview(session, change.path, preview);
          }
          const target = file?.model;
          if (!target || target.getValue() !== change.old.replace(/\r\n?/g, '\n')) {
            throw new Error('Save or reload ' + change.path + ' before renaming this symbol.');
          }
          edits.push({ resource: target.uri, versionId: target.getVersionId(),
            textEdit: { range: target.getFullModelRange(), text: change.text } });
        }
        renderFileTabs(session);
        updateEditor(session.view);
        return { edits };
      } catch (error) { return { edits: [], rejectReason: readableError(error) }; }
    }
  });
  monaco.editor.registerEditorOpener({
    async openCodeEditor(_editor, resource, target) {
      const session = resource.scheme === 'perona-file' && sessions.get(resource.authority);
      if (!session) return false;
      await openPythonLocation(session, resource.path.slice(1), target?.startLineNumber ?? target?.lineNumber,
        target?.startColumn ?? target?.column);
      return true;
    }
  });
}

async function openPythonLocation(session, relative, line, column = 1) {
  if (pythonDialog.open) pythonDialog.close();
  showView(session, 'files');
  await loadPreview(session, relative);
  const { view } = session;
  if (view.file?.model && view.file.relative === relative && line) {
    view.editor.setPosition({ lineNumber: line, column });
    view.editor.revealLineInCenterIfOutsideViewport(line);
    view.editor.focus();
  }
}

function pythonMessage(value = '') {
  pythonElement('message').textContent = value;
}

function renderPythonInterpreter(info) {
  pythonElement('interpreter').textContent = info.error || (info.version
    ? 'Python ' + info.version + ' · ' + info.executable : info.executable);
}

async function pythonWork(label, work) {
  if (!pythonSession || pythonBusy) return;
  pythonBusy = true;
  pythonMessage(label);
  try {
    await work(pythonSession);
    pythonMessage();
  } catch (error) { pythonMessage(readableError(error)); }
  finally { pythonBusy = false; pollPythonDebugger(); }
}

function openPythonDialog() {
  pythonSession = currentProject();
  if (!pythonSession) { setError(new Error('Open a project to use Python tools.')); return; }
  if (document.querySelector('dialog[open]')) return;
  const file = pythonSession.view.file?.relative;
  pythonElement('project').textContent = pythonSession.folder;
  pythonElement('debug-file').textContent = /\.pyw?$/i.test(file || '') ? file : 'Open a Python file to debug it.';
  pythonElement('test').replaceChildren(new Option('All tests', ''));
  pythonElement('test-output').hidden = true;
  pythonElement('test-locations').replaceChildren();
  pythonElement('interpreter').textContent = 'Checking project interpreter…';
  pythonElement('breakpoints').value = pythonSession.view.pythonBreakpoints?.get(file) || '';
  lastPythonDebug = undefined;
  pythonDialog.showModal();
  syncPreview();
  pythonWork('', async session => renderPythonInterpreter(await window.desk.pythonInterpreter(session.id)));
}
for (const [control, automatic] of [['choose', false], ['auto', true]]) {
  pythonElement(control).addEventListener('click', () => pythonWork('Checking interpreter…', async session => {
    const result = await window.desk.choosePythonInterpreter(session.id, automatic);
    if (!result) return;
    renderPythonInterpreter(result);
    for (const file of session.view.files.values()) queuePythonDiagnostics(session, file);
  }));
}
pythonElement('close').addEventListener('click', () => pythonDialog.close());
pythonElement('discover').addEventListener('click', () => pythonWork('Discovering tests…', async session => {
  const result = await window.desk.pythonTests(session.id, 'discover', '');
  pythonElement('test').replaceChildren(new Option('All tests', ''), ...result.tests.map(id => new Option(id, id)));
  showPythonTestOutput(session, result);
}));
pythonElement('run').addEventListener('click', () => pythonWork('Running tests…', async session => {
  showPythonTestOutput(session, await window.desk.pythonTests(session.id, 'run', pythonElement('test').value));
}));

function showPythonTestOutput(session, result) {
  const output = pythonElement('test-output');
  output.hidden = false;
  output.textContent = result.output || 'pytest exited with code ' + result.code + '.';
  const locations = new Map();
  for (const match of result.output.matchAll(/^([^:\r\n]+\.py):(\d+):/gm)) {
    const file = match[1].trim().replaceAll('\\', '/');
    if (!file || file.startsWith('/') || file.split('/').includes('..')) continue;
    locations.set(file + ':' + match[2], [file, Number(match[2])]);
  }
  pythonElement('test-locations').replaceChildren(...[...locations].slice(0, 20).map(([label, [file, line]]) => {
    const button = node('button', label);
    button.type = 'button';
    button.addEventListener('click', () => openPythonLocation(session, file, line));
    return button;
  }));
}

pythonElement('debug-start').addEventListener('click', () => pythonWork('Starting debugger…', async session => {
  const file = session.view.file;
  if (!file || !/\.pyw?$/i.test(file.relative)) throw new Error('Open a Python file first.');
  if (dirty(file)) throw new Error('Save the Python file before debugging.');
  const input = pythonElement('breakpoints').value.trim();
  if (input && !/^\d+(?:\s*[, ]\s*\d+)*$/.test(input)) throw new Error('Enter breakpoint lines separated by commas.');
  const lines = input ? input.split(/[,\s]+/).map(Number) : [];
  session.view.pythonBreakpoints ??= new Map();
  session.view.pythonBreakpoints.set(file.relative, input);
  await window.desk.pythonDebugStart(session.id, file.relative, lines);
}));
for (const button of pythonDebugButtons) button.addEventListener('click', () => pythonWork('', session =>
  window.desk.pythonDebugControl(session.id, button.dataset.pythonDebug)));

async function pollPythonDebugger() {
  const session = pythonSession;
  if (!pythonDialog.open || !session || pythonDebugReading) return;
  pythonDebugReading = true;
  try {
    const view = await window.desk.pythonDebugRead(session.id);
    if (!pythonDialog.open || pythonSession !== session) return;
    const file = session.view.file;
    pythonElement('debug-start').disabled = pythonBusy || view.state !== 'stopped' || !/\.pyw?$/i.test(file?.relative || '');
    for (const button of pythonDebugButtons) {
      button.disabled = pythonBusy || (button.dataset.pythonDebug === 'stop' ? view.state === 'stopped' : view.state !== 'paused');
    }
    const key = JSON.stringify(view);
    if (lastPythonDebug === key) return;
    lastPythonDebug = key;
    pythonElement('debug-status').textContent = { starting: 'Starting', running: 'Running', paused: 'Paused', stopped: 'Stopped' }[view.state];
    pythonElement('debug-output').textContent = view.output || 'Debugger output will appear here.';
    pythonElement('debug-inspect').hidden = view.state !== 'paused';
    const frames = view.frames.map(frame => {
      const source = frame.source?.path?.replaceAll('\\', '/');
      const root = session.folder.replaceAll('\\', '/').replace(/\/$/, '') + '/';
      const relative = source?.toLowerCase().startsWith(root.toLowerCase()) && source.slice(root.length);
      const label = frame.name + ' · ' + (relative || frame.source?.name || '') + ':' + frame.line;
      if (!relative) return node('div', label);
      const button = node('button', label);
      button.type = 'button';
      button.addEventListener('click', () => openPythonLocation(session, relative, frame.line, frame.column));
      return button;
    });
    pythonElement('debug-frames').replaceChildren(...frames);
    pythonElement('debug-locals').textContent = view.locals.map(item => item.name + ' = ' + item.value).join('\n') || 'No local variables.';
  } catch (error) { if (pythonDialog.open) pythonMessage(readableError(error)); }
  finally { pythonDebugReading = false; }
}
setInterval(pollPythonDebugger, 500);
