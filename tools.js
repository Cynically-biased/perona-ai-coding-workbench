const servicesDialog = document.querySelector('#services-dialog');
for (const cancel of document.querySelectorAll('dialog form[method="dialog"] button[type="button"][value="cancel"]')) {
  cancel.addEventListener('click', () => cancel.closest('dialog').close(cancel.value));
}
const serviceTabs = [...servicesDialog.querySelectorAll('[role="tab"]')];
const xamppPanel = document.getElementById('services-xampp-panel');
const projectServerPanel = document.getElementById('services-project-panel');
let activeServiceTab;
const confirmDialog = document.querySelector('#confirm-dialog');
const contextMenu = document.querySelector('#context-menu');
let confirmationPending = false;
let menuTrigger;
let liftedDrag;
let externalDropTarget;
const emptyDragImage = document.createElement('canvas');
emptyDragImage.width = emptyDragImage.height = 1;

function highlightExternalDrop(target) {
  if (externalDropTarget === target) return;
  externalDropTarget?.classList.remove('external-drop-target');
  externalDropTarget = target;
  target?.classList.add('external-drop-target');
}

function configureExternalDrop(target, onDrop) {
  target.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    highlightExternalDrop(target);
  });
  target.addEventListener('dragleave', event => {
    if (externalDropTarget === target && !target.contains(event.relatedTarget)) highlightExternalDrop();
  });
  target.addEventListener('drop', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    highlightExternalDrop();
    onDrop(Array.from(event.dataTransfer.files));
  });
}

// Keep Chromium from navigating to a file dropped outside a supported target.
for (const type of ['dragover', 'drop']) {
  document.addEventListener(type, event => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      highlightExternalDrop();
    }
  });
}

function liftDragItem(event, source, count = 1) {
  releaseDragItem();
  const bounds = source.getBoundingClientRect();
  const floating = node('div', '', 'drag-lift');
  const content = source.cloneNode(true);
  content.removeAttribute('id');
  for (const item of content.querySelectorAll('[id]')) item.removeAttribute('id');
  floating.setAttribute('aria-hidden', 'true');
  floating.inert = true;
  floating.style.width = bounds.width + 'px';
  floating.style.height = bounds.height + 'px';
  floating.append(content);
  document.body.append(floating);
  const badge = count > 1 ? node('span', count + ' items', 'drag-lift-count') : null;
  if (badge) {
    badge.setAttribute('aria-hidden', 'true');
    document.body.append(badge);
  }
  liftedDrag = { source, floating, badge, badgeWidth: badge?.offsetWidth, badgeHeight: badge?.offsetHeight,
    x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  updateDragLift(event);
  event.dataTransfer.setDragImage(emptyDragImage, 0, 0);
  source.classList.add('drag-source-lifted');
  syncPreview();
}

function updateDragLift(event) {
  if (!liftedDrag) return;
  const { floating, badge, badgeWidth, badgeHeight, x, y } = liftedDrag;
  floating.style.transform = 'translate3d(' + (event.clientX - x) + 'px, ' + (event.clientY - y) + 'px, 0)';
  if (badge) {
    const left = Math.max(4, Math.min(event.clientX + 14, innerWidth - badgeWidth - 4));
    const top = Math.max(4, Math.min(event.clientY + 18, innerHeight - badgeHeight - 4));
    badge.style.transform = 'translate3d(' + left + 'px, ' + top + 'px, 0)';
  }
}

function releaseDragItem() {
  if (!liftedDrag) return;
  liftedDrag.source.classList.remove('drag-source-lifted');
  liftedDrag.floating.remove();
  liftedDrag.badge?.remove();
  liftedDrag = undefined;
  syncPreview();
}

document.addEventListener('dragover', updateDragLift, true);
document.addEventListener('dragend', releaseDragItem, true);
document.addEventListener('drop', releaseDragItem, true);

function showContextMenu(event, actions, trigger = event.currentTarget, { hover = false } = {}) {
  event.preventDefault();
  event.stopPropagation();
  if (menuTrigger !== trigger && menuTrigger?.hasAttribute('data-toolbar-menu')) {
    menuTrigger.setAttribute('aria-expanded', 'false');
  }
  menuTrigger = trigger;
  const rect = trigger.getBoundingClientRect();
  const keyboard = event.type === 'contextmenu' && !event.clientX && !event.clientY;
  const anchored = hover || keyboard || event.type === 'click';
  const x = anchored ? rect.left : event.clientX;
  const y = anchored ? rect.bottom : event.clientY;
  const buttons = actions.map(([label, action]) => {
    const button = node('button', label);
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.tabIndex = -1;
    button.addEventListener('click', () => {
      contextMenu.hidePopover();
      if (trigger.isConnected) trigger.focus();
      action();
    });
    return button;
  });
  contextMenu.replaceChildren(...buttons);
  contextMenu.classList.toggle('project-dropdown', trigger.hasAttribute('data-toolbar-menu'));
  if (!contextMenu.matches(':popover-open')) contextMenu.showPopover({ source: trigger });
  contextMenu.style.left = Math.max(4, Math.min(x, innerWidth - contextMenu.offsetWidth - 4)) + 'px';
  contextMenu.style.top = Math.max(4, Math.min(y, innerHeight - contextMenu.offsetHeight - 4)) + 'px';
  if (!hover) buttons[0]?.focus();
}

contextMenu.addEventListener('keydown', event => {
  const items = [...contextMenu.children];
  const index = items.indexOf(document.activeElement);
  const targets = { ArrowDown: (index + 1) % items.length,
    ArrowUp: (index + items.length - 1) % items.length, Home: 0, End: items.length - 1 };
  if (Object.hasOwn(targets, event.key)) {
    event.preventDefault();
    items[targets[event.key]]?.focus();
  }
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault();
    contextMenu.hidePopover();
    menuTrigger?.focus();
  }
});

async function confirmAction(title, message, action, cancel = 'Cancel') {
  if (confirmationPending) return false;
  confirmationPending = true;
  confirmDialog.querySelector('#confirm-title').textContent = title;
  confirmDialog.querySelector('#confirm-message').textContent = message;
  confirmDialog.querySelector('#confirm-action').textContent = action;
  confirmDialog.querySelector('[value="cancel"]').textContent = cancel;
  confirmDialog.returnValue = '';
  try {
    confirmDialog.showModal();
    syncPreview();
    return await new Promise(resolve => {
      confirmDialog.addEventListener('close', () => resolve(confirmDialog.returnValue === 'save'), { once: true });
    });
  } finally {
    confirmationPending = false;
  }
}
let visiblePreview;
let playingPreview;
const previewGuest = document.getElementById('local-preview');
let desktopPlaytest;
let playtestStopping;
let servicesReading = false;

function hidePreview() {
  previewGuest.hidden = true;
  if (visiblePreview) window.desk.previewHide().catch(setError);
  visiblePreview = undefined;
}

function refreshBrowserPreview(session) {
  if (!session || session.view.browserStopped || desktopPlaytest?.session === session) return;
  browserMessage(session, '');
  window.desk.previewReload(session.id).catch(setError);
}

window.desk.onPreviewRefreshShortcut(() => refreshBrowserPreview(visiblePreview));
document.addEventListener('keydown', event => {
  const session = visiblePreview;
  if (!session || event.isComposing || !session.view.previewPanel.contains(event.target)
      || !previewRefreshBindings().includes(previewKeySignature(event))) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) refreshBrowserPreview(session);
}, true);

function browserMessage(session, text) {
  const element = session.view.previewPanel.querySelector('.browser-message');
  if (element.textContent !== text) element.textContent = text;
  element.hidden = !text;
}

function stopBrowserGame(session) {
  if (playingPreview?.session !== session) return;
  const { url } = playingPreview;
  playingPreview = undefined;
  const { view } = session;
  view.previewUrl = url;
  view.browserStopped = true;
  const toolbar = view.previewPanel.querySelector('.browser-toolbar');
  toolbar.querySelector('.browser-url').value = url;
  toolbar.querySelector('.browser-play').hidden = false;
  toolbar.querySelector('.browser-stop').hidden = true;
  if (visiblePreview === session) hidePreview();
  window.desk.previewStopGame(session.id).catch(setError);
  browserMessage(session, 'Game stopped. Select Play to start it again.');
}

function updateDesktopPlaytestControls(session, active) {
  const panel = session.view.previewPanel;
  panel.querySelector('.desktop-play').hidden = active;
  panel.querySelector('.desktop-choose').disabled = active;
  panel.querySelector('.desktop-stop').hidden = !active;
}

function stopDesktopPlaytest(session) {
  if (desktopPlaytest?.session !== session) return;
  desktopPlaytest = undefined;
  playtestStopping = window.desk.previewStopPlaytest(session.id).catch(setError);
  updateDesktopPlaytestControls(session, false);
  browserMessage(session, '');
}

async function startDesktopPlaytest(session) {
  if (!isGameDeveloperMode() || desktopPlaytest) return;
  stopBrowserGame(session);
  const run = { session };
  desktopPlaytest = run;
  hidePreview();
  updateDesktopPlaytestControls(session, true);
  browserMessage(session, 'Starting desktop playtest…');
  try {
    if (playtestStopping) await playtestStopping;
    if (desktopPlaytest !== run) return;
    const result = await window.desk.previewStartPlaytest(session.id, {
      wait: appPreferences.playtestWait, source: appPreferences.playtestSource, window: appPreferences.playtestWindow
    });
    if (desktopPlaytest !== run) return;
    if (!result) {
      stopDesktopPlaytest(session);
      syncPreview();
      return;
    }
    run.ready = true;
    run.docked = result.docked;
    browserMessage(session, (result.docked ? 'Playing · ' : 'Playing in a separate window · ') + result.name);
    syncPreview();
  } catch (error) {
    if (desktopPlaytest !== run) return;
    stopDesktopPlaytest(session);
    syncPreview();
    browserMessage(session, 'Could not start desktop playtest. ' + readableError(error));
  }
}

window.desk.onPreviewPlaytestEnded((id, message) => {
  if (desktopPlaytest?.session.id !== id) return;
  const { session } = desktopPlaytest;
  stopDesktopPlaytest(session);
  syncPreview();
  browserMessage(session, message);
});


function syncPreview() {
  const session = activeChat?.projects.get(activeChat.selectedId);
  const previewVisible = session && isViewVisible(session.view, 'preview');
  if (playingPreview && (!previewVisible || playingPreview.session !== session)) {
    stopBrowserGame(playingPreview.session);
  }
  if (desktopPlaytest && (desktopPlaytest.session !== session
      || (!previewVisible && !(appPreferences.keepWindowDocked)))) {
    stopDesktopPlaytest(desktopPlaytest.session);
  }
  const anyDialog = document.querySelector('dialog[open]');
  const obscured = !previewVisible || anyDialog || liftedDrag || session.dock.busy
    || session.dock.root.querySelector('.dock-controls[open]');
  if (desktopPlaytest?.ready && desktopPlaytest.docked) {
    let bounds = null;
    if (!obscured && !contextMenu.matches(':popover-open')) {
      const { left, top, right, bottom } = session.view.surface.getBoundingClientRect();
      const x = Math.max(0, left), y = Math.max(0, top);
      const width = Math.min(innerWidth, right) - x, height = Math.min(innerHeight, bottom) - y;
      if (width > 0 && height > 0) {
        bounds = [x / innerWidth, y / innerHeight, width / innerWidth, height / innerHeight]
          .map(value => Math.round(value * 100000));
      }
    }
    const layoutKey = JSON.stringify(bounds);
    if (desktopPlaytest.layoutKey !== layoutKey) {
      desktopPlaytest.layoutKey = layoutKey;
      window.desk.previewPlaytestLayout(session.id, bounds).catch(setError);
    }
  }
  if (obscured || session.view.browserStopped || desktopPlaytest) {
    hidePreview();
    return;
  }
  if (session.view.previewUrl === undefined) {
    hidePreview();
    if (!session.view.previewDetecting && (session.running || session.ended)) detectPreview(session);
    return;
  }
  if (!session.view.previewUrl) {
    hidePreview();
    browserMessage(session, 'No site is mapped to this folder. Enter its localhost URL to preview it.');
    return;
  }
  const { x, y, width, height } = session.view.surface.getBoundingClientRect();
  if (!width || !height) { hidePreview(); return; }
  Object.assign(previewGuest.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
  previewGuest.hidden = false;
  visiblePreview = session;
  window.desk.previewShow(session.id, session.view.previewUrl)
    .catch(error => {
      if (visiblePreview === session) {
        hidePreview();
        browserMessage(session, readableError(error));
      }
    });
}

contextMenu.addEventListener('toggle', syncPreview);

async function detectPreview(session, replace = false) {
  const { view } = session;
  if (view.previewDetecting) return;
  view.previewDetecting = true;
  const previous = view.previewUrl;
  try {
    const url = await window.desk.previewSuggest(session.id);
    if (playingPreview?.session === session || view.browserStopped) return;
    if (!replace && (view.previewUrl !== previous || view.previewUrl !== undefined)) return;
    view.previewUrl = url ?? '';
    view.previewPanel.querySelector('.browser-url').value = view.previewUrl;
    if (desktopPlaytest?.session !== session) browserMessage(session, '');
    syncPreview();
  } catch (error) {
    if (playingPreview?.session === session || view.browserStopped) return;
    view.previewUrl ??= '';
    if (desktopPlaytest?.session !== session) browserMessage(session, readableError(error));
  } finally {
    view.previewDetecting = false;
  }
}

function configureTools(session) {
  const { view } = session;
  view.previewPanel = view.root.querySelector('[data-panel="preview"]');
  const toolbar = view.previewPanel.querySelector('.browser-toolbar');
  const address = toolbar.querySelector('input');
  const play = toolbar.querySelector('.browser-play');
  const stopGame = toolbar.querySelector('.browser-stop');
  view.surface = view.previewPanel.querySelector('.browser-surface');
  toolbar.querySelector('.browser-project').addEventListener('click', () => {
    stopDesktopPlaytest(session);
    stopBrowserGame(session);
    view.browserStopped = false;
    detectPreview(session, true);
    syncPreview();
  });
  stopGame.addEventListener('click', () => {
    stopBrowserGame(session);
    play.focus();
  });
  toolbar.querySelector('.desktop-play').addEventListener('click', () => startDesktopPlaytest(session));
  toolbar.querySelector('.desktop-choose').addEventListener('click', async () => {
    if (!isGameDeveloperMode()) return;
    try {
      const name = await window.desk.previewChoosePlaytest(session.id);
      if (name && sessions.get(session.id) === session) browserMessage(session, 'Desktop game selected · ' + name);
    } catch (error) { browserMessage(session, readableError(error)); }
  });
  toolbar.querySelector('.desktop-stop').addEventListener('click', () => {
    stopDesktopPlaytest(session);
    syncPreview();
  });
  view.previewObserver = new ResizeObserver(() => {
    if (activeChat === session.chat && !session.dock.root.hidden && isViewVisible(view, 'preview')) syncPreview();
  });
  view.previewObserver.observe(view.surface);
  toolbar.addEventListener('submit', event => {
    event.preventDefault();
    if (event.submitter === play && !isGameDeveloperMode()) return;
    const url = address.value.trim();
    if (!url) return;
    stopDesktopPlaytest(session);
    stopBrowserGame(session);
    view.browserStopped = false;
    view.previewUrl = address.value = url;
    browserMessage(session, '');
    if (event.submitter === play) {
      window.desk.previewStopGame(session.id).catch(setError);
      playingPreview = { session, url };
      play.hidden = true;
      stopGame.hidden = false;
    }
    syncPreview();
    if (event.submitter === play && visiblePreview === session) previewGuest.focus();
  });
  toolbar.querySelector('.browser-refresh').addEventListener('click', () => refreshBrowserPreview(session));
  toolbar.querySelector('.browser-back').addEventListener('click', () => {
    if (view.browserStopped || desktopPlaytest?.session === session) return;
    browserMessage(session, '');
    window.desk.previewBack(session.id).catch(setError);
  });
}

window.desk.onPreview((id, result) => {
  const session = sessions.get(id);
  if (!session || session.view.browserStopped) return;
  if (result.url) {
    session.view.previewUrl = result.url;
    session.view.previewPanel.querySelector('.browser-url').value = result.url;
  }
  if (desktopPlaytest?.session !== session) {
    browserMessage(session, result.error ? 'Could not load this site: ' + result.error : '');
  }
});

const xamppMessage = document.querySelector('#xampp-message');
const detail = document.querySelector('#xampp-detail');
const detailTitle = document.querySelector('#xampp-detail-title');
const configPath = document.querySelector('#xampp-config-path');
const configText = document.querySelector('#xampp-config-text');
const configSave = document.querySelector('#xampp-config-save');
const serviceLog = document.querySelector('#service-log');
let selectedConfig;
let configBusy = false;
let detailRequest = 0;

function panelMessage(text = '') {
  xamppMessage.textContent = text;
  xamppMessage.hidden = !text;
}

function hasUnsavedServiceConfig() {
  return Boolean(selectedConfig?.revision && configText.value !== selectedConfig.text);
}

async function mayLeaveDetail() {
  return !configBusy && (!hasUnsavedServiceConfig() || await confirmAction(
    'Discard configuration edits?', 'Unsaved XAMPP configuration edits will be lost.', 'Discard edits'));
}

async function closeDetails() {
  if (!await mayLeaveDetail()) return false;
  detailRequest++;
  detail.hidden = true;
  selectedConfig = undefined;
  return true;
}

function toolButton(text, action, disabled = false) {
  const button = node('button', text, 'tool-button');
  button.type = 'button';
  button.disabled = disabled;
  button.addEventListener('click', action);
  return button;
}

function presentDetails(title, config = false) {
  detail.hidden = false;
  detailTitle.textContent = title;
  configPath.hidden = configSave.hidden = configText.hidden = !config;
  serviceLog.hidden = config;
  configSave.disabled = true;
}

async function showLog(label, read) {
  if (!await closeDetails()) return;
  const request = ++detailRequest;
  presentDetails(label);
  serviceLog.textContent = 'Loading…';
  try {
    const output = await read();
    if (request !== detailRequest) return;
    serviceLog.textContent = output || 'No entries found.';
    if (label.endsWith(' log')) serviceLog.scrollTop = serviceLog.scrollHeight;
  } catch (error) {
    if (request === detailRequest) serviceLog.textContent = readableError(error);
  }
}

async function readConfig(id, relative) {
  configBusy = true;
  configText.readOnly = true;
  configSave.disabled = configPath.disabled = true;
  configText.value = '';
  panelMessage('Loading configuration…');
  try {
    const data = await window.desk.xamppConfig(id, relative);
    const text = (data.text || '').replace(/\r\n|\r/g, '\n');
    selectedConfig = { id, relative, revision: data.revision, text };
    configText.value = text;
    panelMessage(data.revision ? '' : 'This configuration can only be previewed.');
  } catch (error) {
    selectedConfig = { id, relative };
    panelMessage(readableError(error));
  } finally {
    configBusy = configPath.disabled = false;
    configText.readOnly = !selectedConfig?.revision;
  }
}

async function openConfig(id, label, files) {
  if (!await closeDetails()) return;
  presentDetails(label, true);
  configPath.replaceChildren(...files.map(file => new Option(file, file)));
  readConfig(id, configPath.value);
}

configPath.addEventListener('change', async () => {
  const target = configPath.value;
  if (!await mayLeaveDetail()) {
    if (selectedConfig) configPath.value = selectedConfig.relative;
    return;
  }
  readConfig(selectedConfig.id, target);
});
configText.addEventListener('input', () => {
  configSave.disabled = configBusy || !hasUnsavedServiceConfig() || selectedConfig?.conflict;
});
configSave.addEventListener('click', async () => {
  if (configSave.disabled || !selectedConfig) return;
  const item = selectedConfig;
  const text = configText.value;
  configBusy = configText.readOnly = configPath.disabled = configSave.disabled = true;
  try {
    const result = await window.desk.xamppConfigSave(item.id, item.relative, item.revision, text);
    if (result.conflict) {
      item.conflict = true;
      panelMessage('Changed on disk. Copy your edits before reopening this configuration.');
    } else {
      item.revision = result.revision;
      item.text = text;
      panelMessage('Saved. Restart the affected module if it needs to reread its configuration.');
    }
  } catch (error) {
    panelMessage(readableError(error));
  } finally {
    configBusy = configText.readOnly = configPath.disabled = false;
    configText.dispatchEvent(new Event('input'));
  }
});
document.querySelector('#xampp-detail-close').addEventListener('click', closeDetails);
async function closeServices() {
  if (await closeDetails()) servicesDialog.close();
}
document.querySelector('#xampp-close').addEventListener('click', closeServices);
servicesDialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeServices();
});
document.querySelector('#xampp-panel-config').addEventListener('click', () =>
  openConfig('panel', 'XAMPP configuration', ['xampp-control.ini']));
document.querySelector('#xampp-netstat').addEventListener('click', () => {
  showLog('Listening TCP ports', async () => (await window.desk.xamppNetstat())
    .sort((a, b) => a.port - b.port)
    .map(row => row.address + ':' + row.port + '   PID ' + row.pid).join('\n'));
});
for (const button of document.querySelectorAll('[data-xampp-utility]')) {
  button.addEventListener('click', () => window.desk.xamppUtility(button.dataset.xamppUtility)
    .catch(error => panelMessage(readableError(error))));
}

async function moduleAction(service, action, button) {
  if (['install', 'remove'].includes(action)) {
    const label = action === 'install' ? 'Register service' : 'Remove service';
    const message = action === 'install'
      ? 'Register ' + service.label + ' as a Windows service?'
      : 'Remove the ' + service.label + ' Windows service registration?';
    if (!await confirmAction(label + '?', message, label)) return;
  }
  button.disabled = true;
  panelMessage('');
  try { await window.desk.xamppControl(service.id, action); }
  catch (error) { panelMessage(readableError(error)); }
  finally {
    servicesDialog.querySelector('#services-list').dataset.snapshot = '';
    renderServices();
  }
}

async function renderServices() {
  if (!servicesDialog.open || xamppPanel.hidden || servicesReading) return;
  servicesReading = true;
  const list = servicesDialog.querySelector('#services-list');
  try {
    const { root, services } = await window.desk.xamppStatus();
    if (!servicesDialog.open) return;
    servicesDialog.querySelector('#xampp-root').textContent = root;
    const signature = JSON.stringify(services.map(({ id, installed, running, busy, issue, pids, ports, service }) =>
      [id, installed, running, busy, issue, pids, ports, service]));
    if (list.dataset.snapshot === signature) return;
    list.dataset.snapshot = signature;
    list.replaceChildren(...services.map(service => {
      const row = node('tr');
      if (service.running) row.classList.add('xampp-running');
      const registration = node('td');
      const serviceText = service.service ? 'Remove' : 'Install';
      if (service.canRegister) registration.append(toolButton(serviceText,
        event => moduleAction(service, service.service ? 'remove' : 'install', event.currentTarget),
        !service.installed || service.busy || service.running));
      else registration.textContent = '—';
      if (service.service) registration.title = service.service.Name;
      const module = node('td', '', 'xampp-module');
      const status = !service.installed ? 'Not installed' : service.busy ? 'Working…' : service.service?.State ?? (service.running ? 'Running' : 'Stopped');
      module.append(node('strong', service.label), node('span', status, 'tool-status'));
      if (service.issue) module.append(node('span', service.issue, 'xampp-issue'));
      const actions = node('td');
      const group = node('div', '', 'xampp-actions');
      group.append(
        toolButton(service.running ? 'Stop' : 'Start',
          event => moduleAction(service, service.running ? 'stop' : 'start', event.currentTarget), !service.installed || service.busy),
        toolButton('Admin', () => window.desk.xamppAdmin(service.id).catch(error => panelMessage(readableError(error))), !service.installed),
        toolButton('Config', () => openConfig(service.id, service.label + ' configuration', service.configs), !service.installed),
        toolButton('Logs', () => showLog(service.label + ' log', () => window.desk.xamppLog(service.id)), !service.installed));
      actions.append(group);
      row.append(registration, module, node('td', service.pids.join(', ') || '—'),
        node('td', service.ports.join(', ') || '—'), actions);
      return row;
    }));
  } catch (error) {
    list.dataset.snapshot = '';
    panelMessage(readableError(error));
  } finally {
    servicesReading = false;
  }
}

function selectServiceTab(tab) {
  activeServiceTab = tab;
  for (const candidate of serviceTabs) {
    const selected = candidate === tab;
    candidate.setAttribute('aria-selected', String(selected));
    candidate.tabIndex = selected ? 0 : -1;
    document.getElementById(candidate.getAttribute('aria-controls')).hidden = !selected;
  }
  if (projectServerPanel.hidden) {
    autoOpenService = false;
    renderServices();
  } else renderProjectService();
}

for (const tab of serviceTabs) {
  tab.addEventListener('click', () => selectServiceTab(tab));
  tab.addEventListener('keydown', event => {
    const index = serviceTabs.indexOf(tab);
    const next = {
      ArrowLeft: (index + serviceTabs.length - 1) % serviceTabs.length,
      ArrowRight: (index + 1) % serviceTabs.length,
      Home: 0,
      End: serviceTabs.length - 1
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectServiceTab(serviceTabs[next]);
    serviceTabs[next].focus();
  });
}

document.querySelector('#open-services').addEventListener('click', () => {
  servicesDialog.showModal();
  openProjectService();
  selectServiceTab(activeServiceTab ?? serviceTabs[currentProject() ? 0 : 1]);
  syncPreview();
});
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', syncPreview);

setInterval(() => {
  if (servicesDialog.open) {
    renderServices();
    renderProjectService();
  }
}, 1800);

const projectServicePanel = document.getElementById('project-service');
const serviceField = name => document.getElementById('project-service-' + name);
const serviceButtons = Object.fromEntries([...projectServicePanel.querySelectorAll('[data-project-service]')]
  .map(button => [button.dataset.projectService, button]));
let serviceSession;
let serviceSnapshot;
let serviceActionBusy = false;
let serviceReading = false;
let serviceError = '';
let autoOpenService = false;

function syncServiceFields() {
  const kind = serviceField('kind').value;
  serviceField('target-label').textContent = { django: 'Django entry file', fastapi: 'FastAPI entry point',
    custom: 'Start command' }[kind];
  serviceField('python-row').hidden = kind === 'custom';
}

serviceField('kind').addEventListener('change', () => {
  const kind = serviceField('kind').value;
  serviceField('target').value = { django: 'manage.py', fastapi: 'main:app', custom: '' }[kind];
  syncServiceFields();
});

async function openServicePreview(session, url) {
  if (!await mayLeaveDetail() || session !== serviceSession || sessions.get(session.id) !== session) return;
  servicesDialog.close();
  const view = session.view;
  stopDesktopPlaytest(session);
  stopBrowserGame(session);
  view.browserStopped = false;
  view.previewUrl = view.previewPanel.querySelector('.browser-url').value = url;
  browserMessage(session, '');
  showView(session, 'preview');
  syncPreview();
}

async function renderProjectService() {
  const session = serviceSession;
  if (!servicesDialog.open || projectServerPanel.hidden || !session || serviceReading) return;
  serviceReading = true;
  try {
    const snapshot = await window.desk.readProjectService(session.id);
    if (!servicesDialog.open || projectServerPanel.hidden || session !== serviceSession) return;
    if (!serviceSnapshot) {
      for (const [field, value] of Object.entries(snapshot.profile)) serviceField(field).value = value;
      syncServiceFields();
    }
    serviceSnapshot = snapshot;
    const running = snapshot.state !== 'stopped';
    serviceButtons.start.disabled = serviceActionBusy || running;
    serviceButtons.stop.disabled = serviceActionBusy || !running;
    serviceButtons.restart.disabled = serviceActionBusy || !running;
    serviceButtons.save.disabled = serviceActionBusy;
    serviceButtons.preview.disabled = serviceActionBusy || snapshot.state !== 'ready';
    const state = serviceField('state');
    state.dataset.state = snapshot.state;
    state.textContent = { starting: 'Starting', ready: 'Ready', running: 'Running', stopped: 'Stopped' }[snapshot.state];
    serviceField('status').textContent = serviceError || snapshot.message || {
      starting: 'Waiting for the preview server…', ready: 'Listening at ' + snapshot.url,
      running: 'Waiting for the configured preview URL.', stopped: 'Start the server to open its preview.'
    }[snapshot.state];
    const log = serviceField('log');
    const output = snapshot.log || 'Server output will appear here.';
    if (log.textContent !== output) {
      const wasAtBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
      log.textContent = output;
      if (wasAtBottom) log.scrollTop = log.scrollHeight;
    }
    if (snapshot.state === 'ready' && autoOpenService && !serviceActionBusy && !hasUnsavedServiceConfig()) {
      autoOpenService = false;
      await openServicePreview(session, snapshot.url);
    }
  } catch (error) {
    if (session === serviceSession && servicesDialog.open) serviceField('status').textContent = readableError(error);
  } finally { serviceReading = false; }
}

for (const [action, button] of Object.entries(serviceButtons)) {
  button.addEventListener('click', async () => {
    if (!serviceSession || serviceActionBusy) return;
    if (action === 'preview') return openServicePreview(serviceSession, serviceSnapshot.url);
    serviceActionBusy = true;
    serviceError = '';
    autoOpenService = false;
    for (const control of Object.values(serviceButtons)) control.disabled = true;
    const profile = Object.fromEntries(['kind', 'target', 'url', 'python'].map(field => [field, serviceField(field).value]));
    try {
      await window.desk.controlProjectService(serviceSession.id, action, profile);
      autoOpenService = !projectServerPanel.hidden && (action === 'start' || action === 'restart');
    } catch (error) {
      serviceError = readableError(error);
    } finally {
      serviceActionBusy = false;
      renderProjectService();
    }
  });
}

function openProjectService() {
  serviceSession = currentProject();
  serviceSnapshot = undefined;
  serviceError = '';
  autoOpenService = false;
  projectServicePanel.hidden = !serviceSession;
  document.getElementById('services-no-project').hidden = Boolean(serviceSession);
  if (!serviceSession) return;
  serviceField('folder').textContent = serviceSession.folder;
  serviceField('log').textContent = 'Server output will appear here.';
  serviceField('state').dataset.state = 'loading';
  serviceField('state').textContent = 'Loading';
  serviceField('status').textContent = 'Loading project service…';
  for (const control of Object.values(serviceButtons)) control.disabled = true;
}
