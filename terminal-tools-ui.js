(() => {
  const field = name => document.getElementById('terminal-tool-' + name);
  const controls = field('controls');
  const status = field('status');
  const releasePanel = field('releases');
  let tools;

  const button = (label, action) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', action);
    return element;
  };

  function row(label, detail, action) {
    const element = document.createElement('div');
    element.className = 'settings-row';
    const name = document.createElement('span');
    name.textContent = label;
    if (detail) {
      const description = document.createElement('small');
      description.textContent = detail;
      name.append(description);
    }
    element.append(name, action);
    return element;
  }

  async function run(message, operation, refresh = true) {
    if (controls.disabled) return;
    controls.disabled = true;
    status.textContent = message;
    try {
      await operation();
      if (refresh) await load();
      status.textContent = '';
    } catch (error) {
      status.textContent = readableError(error);
      if (refresh && tools) render();
    } finally {
      controls.disabled = false;
    }
  }

  function renderCatalog() {
    const query = field('query').value.trim().toLowerCase();
    field('catalog').replaceChildren(...tools.catalog.filter(item =>
      (item.name + ' ' + item.repo).toLowerCase().includes(query)).map(item =>
      row(item.name, item.repo, button('Choose version', () => showReleases(item)))));
  }

  function render() {
    const select = field('shell');
    select.replaceChildren(new Option('Git Bash', ''), ...tools.items
      .filter(item => item.kind === 'shell' || item.kind === 'fish')
      .map(item => new Option(item.name, item.id)));
    select.value = tools.shell;
    field('installed').replaceChildren(...tools.items.map(item => row(item.name,
      [item.detectedVersion || item.version, { tool: 'Available to project shells', plugin: 'Fish only' }[item.kind] || 'Shell',
        item.source].filter(Boolean).join(' · '),
      button('Uninstall', () => run('Removing ' + item.name + '…', () => window.desk.uninstallTerminalTool(item.id))))));
    if (!tools.items.length) field('installed').textContent = 'No packages installed in Perona.';
    field('fish').hidden = !tools.items.some(item => item.kind === 'fish');
    renderCatalog();
  }

  async function load() {
    tools = await window.desk.listTerminalTools();
    render();
  }

  function showReleases(item) {
    releasePanel.hidden = true;
    run('Looking for portable Windows releases…', async () => {
      const releases = await window.desk.terminalToolReleases(item.repo, item.kind);
      if (!releases.length) throw new Error('No supported Windows release was found. You can import a portable executable.');
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Release version');
      for (const release of releases) select.add(new Option(release.version + ' · ' + release.name, release.id));
      const source = document.createElement('p');
      source.className = 'settings-help terminal-tool-source';
      const update = () => { source.textContent = releases.find(release => release.id === Number(select.value)).url; };
      select.addEventListener('change', update);
      update();
      releasePanel.replaceChildren(select, source, button('Install selected release', () => run(
        'Downloading and verifying ' + item.name + '…', async () => {
          await window.desk.installTerminalTool({ ...item, asset: Number(select.value) });
          releasePanel.hidden = true;
        })));
      releasePanel.hidden = false;
    }, false);
  }

  document.querySelector('[data-settings-category="terminal-tools"]').addEventListener('click', () =>
    run('Checking installed packages…', load, false));
  field('query').addEventListener('input', () => { if (tools) renderCatalog(); });
  field('search').addEventListener('click', () => run('Searching GitHub…', async () => {
    const results = await window.desk.searchTerminalTools(field('query').value);
    field('results').replaceChildren(...results.map(item => row(item.repo, item.description,
      button('Use repository', () => {
        field('custom').open = true;
        field('repo').value = item.repo;
        field('program').focus();
      }))));
    if (!results.length) field('results').textContent = 'No repositories found.';
  }, false));
  field('shell').addEventListener('change', () => run('Changing the default shell…', () =>
    window.desk.setDefaultTerminalShell(field('shell').value)));
  field('find').addEventListener('click', () => {
    const repo = field('repo').value.trim();
    const program = field('program').value.trim();
    if (!/^[\w.-]+\.exe$/i.test(program)) {
      status.textContent = 'Enter the executable name from the Windows release.';
      return;
    }
    showReleases({ repo, kind: field('kind').value, program, name: program.slice(0, -4) });
  });
  field('import').addEventListener('click', () => run('Importing portable executable…', () =>
    window.desk.importTerminalTool(field('kind').value)));
  field('plugin-add').addEventListener('click', () => run('Installing Fish plugin…', async () => {
    await window.desk.installTerminalPlugin(field('plugin-repo').value);
    field('plugin-repo').value = '';
  }));
  field('reset').addEventListener('click', () => {
    const reset = field('reset');
    if (reset.dataset.confirm !== 'true') {
      reset.dataset.confirm = 'true';
      reset.textContent = 'Confirm clearing terminal settings';
      return;
    }
    delete reset.dataset.confirm;
    reset.textContent = 'Clear terminal settings';
    run('Clearing Perona’s terminal settings…', () => window.desk.resetTerminalConfiguration());
  });
})();
