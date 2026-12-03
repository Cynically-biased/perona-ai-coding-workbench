const mergeDialog = document.getElementById('merge-dialog');

function configureGit(session) {
  const panel = session.view.root.querySelector('[data-panel="git"]');
  const find = selector => panel.querySelector(selector);
  const git = session.view.git = {
    controls: find('.git-controls'),
    refresh: find('.git-refresh'),
    compare: find('.git-compare'),
    message: find('.git-message'),
    repository: find('.git-repository'),
    branch: find('.git-branch'),
    originLabel: find('.git-origin-label'),
    connect: find('.git-connect'),
    author: find('.git-author'),
    files: find('.git-files'),
    actions: Object.fromEntries(Array.from(panel.querySelectorAll('[data-git-action]'),
      button => [button.dataset.gitAction, button])),
    origin: find('.git-origin'),
    identity: find('.git-identity'),
    commit: find('.git-commit'),
    untrack: find('.git-untrack'),
    untrackPanel: find('.git-untrack-panel'),
    tracked: find('.git-tracked-paths'),
    trackedSelection: find('.git-tracked-selection'),
    selection: { paths: new Set(), anchor: undefined },
    stageSelected: find('.git-stage-selected'),
    unstageSelected: find('.git-unstage-selected'),
    removeSelected: find('.git-remove-selected')
  };

  git.refresh.addEventListener('click', () => refreshGit(session));
  git.compare.addEventListener('click', () => compareGitMerge(session));
  find('.git-clone').addEventListener('click', () => openCloneDialog(session.agent));
  for (const [action, button] of Object.entries(git.actions)) {
    button.addEventListener('click', async () => {
      let data;
      if (action === 'push') {
        const { branch, push } = git.status;
        if (!await confirmAction('Push ' + branch + '?', 'Destination: ' + push, 'Push')) return;
        data = { branch, push };
      }
      if (action === 'pull') {
        await compareGitMerge(session);
        return;
      }
      if (action === 'stage-all'
          && !await confirmAction('Stage all changes?',
            'This includes untracked files. Review the file list for secrets before publishing.', 'Stage all')) return;
      runGitAction(session, action, data);
    });
  }
  for (const button of panel.querySelectorAll('[data-git-provider]')) {
    button.addEventListener('click', () => window.desk.gitCreatePage(button.dataset.gitProvider)
      .catch(error => { git.message.textContent = readableError(error); }));
  }
  for (const [action, form] of [['origin', git.origin], ['identity', git.identity], ['commit', git.commit]]) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      const input = form.querySelector('input');
      const data = action === 'identity'
        ? { name: input.value, email: form.elements.email.value } : input.value;
      runGitAction(session, action === 'origin' && git.status?.origin ? 'change-origin' : action, data);
    });
  }
  const pathInput = git.untrack.querySelector('input');
  git.stageSelected.addEventListener('click', () => runGitAction(session, 'stage-selected', selectedGitPaths(git).stage));
  git.unstageSelected.addEventListener('click', () => runGitAction(session, 'unstage-selected', selectedGitPaths(git).unstage));
  git.removeSelected.addEventListener('click', () => removeGitSelection(session, selectedGitPaths(git).remove));
  git.tracked.id = 'git-tracked-' + session.id;
  pathInput.setAttribute('list', git.tracked.id);
  git.untrackPanel.addEventListener('toggle', () => {
    if (git.untrackPanel.open) loadTrackedGitPaths(session);
  });
  git.untrack.addEventListener('submit', async event => {
    event.preventDefault();
    const paths = [...git.trackedSelection.querySelectorAll('input:checked')].map(input => input.value);
    if (pathInput.value.trim()) paths.push(pathInput.value.trim());
    await removeGitSelection(session, paths);
  });
}

function selectedGitPaths(git) {
  const files = (git.status?.files ?? []).filter(file => git.selection.paths.has(file.path));
  return {
    stage: files.filter(file => file.code[1] !== ' ').map(file => file.path),
    unstage: files.filter(file => ![' ', '?'].includes(file.code[0])).map(file => file.path),
    remove: files.filter(file => file.code !== '??' && file.code[0] !== 'D').map(file => file.path)
  };
}

function updateGitSelection(git) {
  const { stage, unstage, remove } = selectedGitPaths(git);
  git.stageSelected.disabled = !stage.length;
  git.unstageSelected.disabled = !unstage.length;
  git.removeSelected.disabled = !remove.length || git.status.conflicts;
  for (const button of git.files.querySelectorAll('[data-git-path]')) {
    button.setAttribute('aria-pressed', String(git.selection.paths.has(button.dataset.gitPath)));
  }
}

async function removeGitSelection(session, paths) {
  if (!paths.length || session.view.git.busy) return;
  const selection = [...new Set(paths)];
  const subject = selection.length === 1 ? selection[0] : selection.length + ' selected files or folders';
  if (await confirmAction('Remove from Git?',
    subject + ' will be staged for removal. Your local copies stay. Commit and push to apply this to the remote branch.',
    'Stage removal')) await runGitAction(session, 'untrack', selection);
}

async function compareGitMerge(session) {
  const git = session.view.git;
  if (git.busy || !git.pullSource || document.querySelector('dialog[open]')) return;
  const status = mergeDialog.querySelector('#merge-status');
  const files = mergeDialog.querySelector('#merge-files');
  const summary = mergeDialog.querySelector('#merge-summary');
  const diffSection = mergeDialog.querySelector('#merge-diff-section');
  const diff = mergeDialog.querySelector('#merge-diff');
  const apply = mergeDialog.querySelector('#merge-apply');
  const source = git.pullSource;
  const selections = new Map();
  let plan;
  let closed = false;
  status.textContent = 'Fetching and comparing ' + source + '…';
  files.replaceChildren();
  files.hidden = summary.hidden = diffSection.hidden = true;
  diffSection.open = false;
  apply.disabled = true;
  mergeDialog.returnValue = '';
  mergeDialog.addEventListener('close', async () => {
    closed = true;
    if (mergeDialog.returnValue !== 'merge' || !plan || apply.disabled || sessions.get(session.id) !== session) return;
    if ([...sessions.values()].some(item => item.folder.toLowerCase() === session.folder.toLowerCase()
        && hasUnsavedFile(item.view))) {
      git.message.textContent = 'Save your editor changes before merging.';
      return;
    }
    const choices = [...selections].filter(([, select]) => select.value)
      .map(([path, select]) => ({ path, side: select.value }));
    await runGitAction(session, 'pull', { head: plan.head, branch: plan.branch, incoming: plan.incoming, choices });
  }, { once: true });
  mergeDialog.showModal();
  syncPreview();
  try {
    plan = await window.desk.gitAction(session.id, 'compare-merge', source);
    if (closed || !mergeDialog.open) return;
    const counts = plan.localOnly + ' local-only and ' + plan.incomingOnly + ' incoming commit(s). ';
    status.textContent = counts + (plan.incomingOnly
      ? 'Choose a version for each conflict. You can also override Git’s merge for other files.'
      : 'There are no incoming commits to merge.');
    if (plan.diff === null) status.textContent += ' The full comparison is too large to display.';
    const updateApply = () => {
      apply.disabled = !plan.incomingOnly || plan.files.some(file => file.conflict && !selections.get(file.path).value);
    };
    if (plan.incomingOnly) {
      const rows = document.createDocumentFragment();
      for (const file of plan.files) {
        const row = node('label');
        const select = node('select');
        select.add(new Option(file.conflict ? 'Choose a version' : 'Merge automatically', ''));
        select.add(new Option(file.local ? 'Keep local file' : 'Use local deletion', 'local'));
        select.add(new Option(file.remote ? 'Use remote file' : 'Use remote deletion', 'remote'));
        select.addEventListener('change', updateApply);
        selections.set(file.path, select);
        row.append(node('span', file.path + (file.conflict ? ' · Conflict' : '')), select);
        rows.append(row);
      }
      files.append(rows);
      files.hidden = !selections.size;
    }
    summary.textContent = plan.summary.trim();
    summary.hidden = !summary.textContent;
    diff.textContent = plan.diff || '';
    diffSection.hidden = !plan.diff;
    updateApply();
  } catch (error) {
    if (!closed && mergeDialog.open) status.textContent = readableError(error);
  }
}

async function loadTrackedGitPaths(session) {
  const git = session.view.git;
  try {
    const paths = await window.desk.gitTrackedPaths(session.id);
    const selected = new Set([...git.trackedSelection.querySelectorAll('input:checked')].map(input => input.value));
    git.tracked.replaceChildren(...paths.map(path => new Option(path, path)));
    git.trackedSelection.replaceChildren(...paths.map(path => {
      const label = node('label');
      const checkbox = node('input');
      checkbox.type = 'checkbox';
      checkbox.value = path;
      checkbox.checked = selected.has(path);
      const name = node('span', path);
      name.title = path;
      label.append(checkbox, name);
      return label;
    }));
  } catch {
    git.tracked.replaceChildren();
    git.trackedSelection.replaceChildren();
  }
}

function renderGit(session, status) {
  const git = session.view.git;
  git.status = status;
  git.actions.init.hidden = status.kind !== 'uninitialized';
  git.repository.hidden = status.kind !== 'ready';
  if (status.kind !== 'ready') {
    return {
      missing: 'Install Git for Windows and restart Perona to use this tab.',
      uninitialized: 'Initialize Git in this project folder to start tracking changes.',
      nested: 'This folder is inside a repository. Select its root to manage Git. ' + status.root
    }[status.kind];
  }

  git.branch.textContent = (status.branch || 'Detached HEAD')
    + (status.upstream ? ' · Tracking ' + status.upstream : '');
  git.originLabel.textContent = status.origin ? 'Origin · ' + status.origin : '';
  git.connect.hidden = Boolean(status.origin);
  git.origin.querySelector('button').textContent = status.origin ? 'Change origin' : 'Connect origin';
  git.actions.fetch.disabled = !status.origin;
  git.pullSource = status.upstream || (status.origin && status.branch ? 'origin/' + status.branch : '');
  git.actions.pull.disabled = !status.head || !status.branch || !git.pullSource;
  git.compare.disabled = git.actions.pull.disabled;
  git.actions.push.disabled = !status.origin || !status.push || !status.branch
    || !status.head || status.push.includes('\n');
  git.actions['stage-all'].disabled = status.conflicts || !status.files.some(file => file.code[1] !== ' ');
  git.actions['unstage-all'].disabled = status.conflicts
    || !status.files.some(file => ![' ', '?'].includes(file.code[0]));
  git.commit.querySelector('button').disabled = status.conflicts || !status.name || !status.email
    || !status.files.some(file => ![' ', '?'].includes(file.code[0]));
  git.identity.elements.author.value = status.name;
  git.identity.elements.email.value = status.email;
  if (!status.name || !status.email) git.author.open = true;

  const ordered = status.files.map(file => file.path);
  const available = new Set(ordered);
  for (const path of git.selection.paths) if (!available.has(path)) git.selection.paths.delete(path);
  const entries = status.files.map(file => {
    const item = node('li');
    const staged = ![' ', '?'].includes(file.code[0]);
    const label = node('button', file.path, 'git-file-select');
    label.type = 'button';
    label.dataset.gitPath = file.path;
    label.addEventListener('click', event => {
      selectListedPath(git.selection, file.path, ordered, event);
      updateGitSelection(git);
    });
    label.title = file.path;
    item.append(label, node('small', file.code[0] === 'D' ? 'Staged removal' : file.code === '??' ? 'Untracked'
      : staged && file.code[1] !== ' ' ? 'Staged + modified'
      : staged ? 'Staged' : 'Modified'));
    if (file.code[1] !== ' ') item.append(toolButton('Stage', () => runGitAction(session, 'stage', file.path)));
    if (staged) item.append(toolButton('Unstage', () => runGitAction(session, 'unstage', file.path)));
    return item;
  });
  git.files.replaceChildren(...entries);
  updateGitSelection(git);
  if (status.conflicts) return 'Resolve conflicts in the editor, then stage the resolved files.';
  return status.files.length ? '' : 'No uncommitted changes.';
}

const gitSuccess = {
  init: 'Git initialized.', origin: 'Origin connected.', identity: 'Commit author saved.',
  'change-origin': 'Origin URL updated.',
  commit: 'Commit created.', fetch: 'Fetched from origin.', pull: 'Pulled remote changes.',
  push: 'Pushed to origin.', untrack: 'Removal staged. Local copies are still on disk.',
  'stage-selected': 'Selected changes staged.', 'unstage-selected': 'Selected changes unstaged.',
  'unstage-all': 'All changes unstaged. Your files are still on disk.'
};

async function refreshGit(session, action, data) {
  const git = session.view.git;
  if (git.busy) return;
  git.busy = true;
  git.controls.disabled = git.refresh.disabled = true;
  git.message.textContent = action ? 'Running Git…' : 'Checking Git…';
  let error = '';
  try {
    if (action) {
      try {
        await window.desk.gitAction(session.id, action, data);
        if (action === 'change-origin') git.origin.reset();
        else if (['commit', 'origin', 'untrack'].includes(action)) {
          git[action].reset();
          if (action === 'untrack') {
            for (const input of git.trackedSelection.querySelectorAll('input:checked')) input.checked = false;
          }
        }
        if (isViewVisible(session.view, 'changes')) loadChanges(session);
      } catch (failure) {
        error = readableError(failure);
      }
    }
    const notice = renderGit(session, await window.desk.gitStatus(session.id));
    if (git.untrackPanel.open && git.status.kind === 'ready') loadTrackedGitPaths(session);
    git.message.textContent = error || gitSuccess[action] || notice;
    git.controls.disabled = false;
  } catch (failure) {
    git.message.textContent = [error, readableError(failure)].filter(Boolean).join(' ');
  } finally {
    git.busy = git.refresh.disabled = false;
  }
}

function runGitAction(session, action, data) {
  return refreshGit(session, action, data);
}
