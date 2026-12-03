const quickFilesDialog = document.getElementById('quick-open-dialog');
const quickFilesQuery = document.getElementById('quick-open-query');
const quickFilesResults = document.getElementById('quick-open-results');
const quickFilesStatus = document.getElementById('quick-open-status');
let quickFilesRequest = 0;
let quickFilesIndex;
let quickFileSession;
let quickFileSelected = 0;

async function openQuickFiles(session) {
  if (!session || document.querySelector('dialog[open]')) return;
  const request = ++quickFilesRequest;
  quickFileSession = session;
  quickFilesIndex = undefined;
  quickFilesQuery.value = '';
  quickFilesResults.replaceChildren();
  quickFilesStatus.textContent = 'Finding project files…';
  quickFilesDialog.showModal();
  quickFilesQuery.focus();
  syncPreview();
  try {
    const index = await window.desk.quickOpenFiles(session.id);
    if (!quickFilesDialog.open || request !== quickFilesRequest) return;
    quickFilesIndex = index;
    renderQuickFiles();
  } catch (error) {
    if (quickFilesDialog.open && request === quickFilesRequest) quickFilesStatus.textContent = readableError(error);
  }
}

function quickFileMatches(files, query) {
  const tokens = query.toLowerCase().trim().replaceAll('\\', '/').split(/\s+/).filter(Boolean);
  return files.flatMap(relative => {
    const lower = relative.toLowerCase();
    if (!tokens.every(token => lower.includes(token))) return [];
    const filename = lower.split('/').at(-1);
    const rank = tokens.reduce((score, token) => score + (filename === token ? 4
      : filename.startsWith(token) ? 3 : filename.includes(token) ? 2 : 1), 0);
    return [{ relative, rank }];
  }).sort((a, b) => b.rank - a.rank || a.relative.length - b.relative.length || a.relative.localeCompare(b.relative));
}

function renderQuickFiles() {
  if (!quickFilesIndex) return;
  const matches = quickFileMatches(quickFilesIndex.files, quickFilesQuery.value);
  const limit = 60;
  quickFilesStatus.textContent = (matches.length ? (matches.length > limit ? 'Showing the first ' + limit + ' matches.' : '')
    : 'No matching files.') + (quickFilesIndex.truncated ? ' The project scan reached its limit.' : '');
  quickFilesResults.replaceChildren(...matches.slice(0, limit).map(({ relative }) => {
    const button = node('button');
    button.type = 'button';
    const name = relative.split('/').at(-1);
    button.append(fileFormatBadge(name), node('strong', name), node('span', parentDirectory(relative) || 'Project root'));
    button.addEventListener('click', () => {
      const session = quickFileSession;
      quickFilesDialog.close();
      if (sessions.get(session.id) !== session) return;
      showView(session, 'files');
      loadPreview(session, relative);
    });
    return button;
  }));
  selectQuickFile(0);
}

function selectQuickFile(index, scroll = false) {
  const rows = [...quickFilesResults.children];
  if (!rows.length) return;
  quickFileSelected = Math.min(rows.length - 1, Math.max(0, index));
  for (const [i, row] of rows.entries()) row.classList.toggle('quick-open-selected', i === quickFileSelected);
  if (scroll) rows[quickFileSelected].scrollIntoView({ block: 'nearest' });
}
quickFilesQuery.addEventListener('input', renderQuickFiles);
quickFilesQuery.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    selectQuickFile(quickFileSelected + (event.key === 'ArrowDown' ? 1 : -1), true);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    quickFilesResults.children[quickFileSelected]?.click();
  }
});
document.addEventListener('keydown', event => {
  if (event.code !== 'KeyP' || !event.ctrlKey || event.shiftKey || event.altKey || event.metaKey
      || event.isComposing || event.target.closest?.('.xterm')) return;
  const session = currentProject();
  if (!session || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  openQuickFiles(session);
}, true);

async function revealEditorFile(session) {
  const { view } = session;
  const relative = view.file?.relative;
  if (!relative || view.fileBusy) return;
  const parts = relative.split('/');
  for (let depth = 1; depth < parts.length; depth++) view.expandedFolders.add(parts.slice(0, depth).join('/'));
  await loadFiles(session);
  if (view.file?.relative !== relative) return;
  const entry = view.filesPanel.querySelector('[data-file-path="' + CSS.escape(relative) + '"]');
  if (!entry) {
    updateEditor(view, 'The file could not be located in the project tree.');
    return;
  }
  entry.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  entry.focus({ preventScroll: true });
}

function formattedFileType(relative) {
  if (/\.(?:md|markdown|mdown)$/i.test(relative)) return 'markdown';
  if (/\.(?:csv|tsv)$/i.test(relative)) return relative.toLowerCase().endsWith('.tsv') ? 'tsv' : 'csv';
}

async function showFormattedFile(container, format, text) {
  const panel = node('div', '', 'formatted-file ' + format);
  container.append(panel);
  if (format === 'markdown') {
    panel.textContent = 'Rendering Markdown…';
    try {
      const [{ marked }, { default: DOMPurify }] = await Promise.all([
        import('./node_modules/marked/lib/marked.esm.js'),
        import('./node_modules/dompurify/dist/purify.es.mjs')
      ]);
      if (!panel.isConnected) return;
      const clean = DOMPurify.sanitize(marked.parse(text, { gfm: true }), {
        RETURN_DOM_FRAGMENT: true, USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'img'],
        FORBID_ATTR: ['style', 'href', 'id', 'name']
      });
      panel.replaceChildren(clean);
    } catch (error) {
      if (panel.isConnected) panel.textContent = readableError(error);
    }
    return;
  }

  const maxRows = 250, maxColumns = 60;
  const { data: rows, errors, meta } = Papa.parse(text, {
    delimiter: format === 'tsv' ? '\t' : ',', skipEmptyLines: 'greedy', preview: maxRows + 1
  });
  const headers = rows.shift();
  if (!headers) {
    panel.textContent = 'This file is empty.';
    return;
  }
  const width = Math.min(maxColumns, Math.max(headers.length, ...rows.map(row => row.length)));
  const table = node('table');
  const header = table.createTHead().insertRow();
  for (let i = 0; i < width; i++) {
    const cell = node('th', headers[i] || 'Column ' + (i + 1));
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (let i = 0; i < width; i++) row.insertCell().textContent = values[i] ?? '';
  }
  if (errors.length) panel.append(node('p', 'Some rows could not be parsed cleanly. Check the source.', 'view-state'));
  if (meta.truncated || headers.length > maxColumns || rows.some(row => row.length > maxColumns)) {
    panel.append(node('p', 'Preview shows up to 250 rows and 60 columns.', 'view-state'));
  }
  panel.append(table);
}
