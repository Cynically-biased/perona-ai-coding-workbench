const fs = require('node:fs/promises');
const { existsSync, createWriteStream } = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const yauzl = require('yauzl');

const run = promisify(execFile);
const limit = 512 * 1024 * 1024;
const catalog = [
  { name: 'Fish', repo: 'msys2/msys2-installer', kind: 'fish', executable: 'fish.exe' },
  { name: 'Nushell', repo: 'nushell/nushell', kind: 'shell', executable: 'nu.exe' },
  { name: 'zoxide', repo: 'ajeetdsouza/zoxide', kind: 'tool', executable: 'zoxide.exe' },
  { name: 'uv', repo: 'astral-sh/uv', kind: 'tool', executable: 'uv.exe' }
];
const repoPattern = /^[\w.-]+\/[\w.-]+$/;
const executablePattern = /^[\w.-]+\.exe$/i;
const portableAsset = /(?:^|[-_.])(?:windows|win64|win|mingw)(?=[-_.]).*\.zip$|(?:^|[-_.])(?:windows|win64)\.zip$/i;

// Readline offers undo. Save the command before each undo so Ctrl+Y can restore it.
const bashEditing = String.raw`
stty susp undef 2>/dev/null
__perona_undo_before() {
    if [[ $READLINE_LINE != "$__perona_undone_line" ]]; then
        __perona_redo_lines=()
        __perona_redo_points=()
    fi
    __perona_before_line=$READLINE_LINE
    __perona_before_point=$READLINE_POINT
}
__perona_undo_after() {
    if [[ $READLINE_LINE != "$__perona_before_line" ]]; then
        __perona_redo_lines+=("$__perona_before_line")
        __perona_redo_points+=("$__perona_before_point")
    fi
    __perona_undone_line=$READLINE_LINE
}
__perona_redo() {
    if [[ $READLINE_LINE != "$__perona_undone_line" ]]; then
        __perona_redo_lines=()
        __perona_redo_points=()
        return
    fi
    local last=$((\${#__perona_redo_lines[@]} - 1))
    if (( last >= 0 )); then
        READLINE_LINE=\${__perona_redo_lines[last]}
        READLINE_POINT=\${__perona_redo_points[last]}
        unset '__perona_redo_lines[last]' '__perona_redo_points[last]'
        __perona_undone_line=$READLINE_LINE
    fi
}
bind -x '"\e[27;5;122~": __perona_undo_before'
bind -x '"\e[27;5;90~": __perona_undo_after'
bind -x '"\C-y": __perona_redo'
bind '"\C-_": undo'
bind '"\C-z": "\e[27;5;122~\C-_\e[27;5;90~"'
`.replaceAll('\\${', '${');

async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(180000),
    headers: { 'User-Agent': 'Perona-Terminal-Tools' } });
  if (!response.ok) throw new Error('Download request failed (' + response.status + ').');
  return response;
}

async function download(url, file, digest) {
  const response = await request(url);
  const checksum = /^sha256:[a-f0-9]{64}$/i.test(digest || '') ? createHash('sha256') : null;
  let length = 0;
  const cap = new Transform({
    transform(chunk, encoding, callback) {
      length += chunk.length;
      if (length > limit) callback(new Error('Download exceeds the 512 MB limit.'));
      else {
        checksum?.update(chunk);
        callback(null, chunk);
      }
    }
  });
  await pipeline(response.body, cap, createWriteStream(file, { flags: 'wx' }));
  if (checksum && 'sha256:' + checksum.digest('hex') !== digest.toLowerCase()) {
    throw new Error('The downloaded file did not match the release checksum.');
  }
}

async function extractZip(file, root) {
  const zip = await promisify(yauzl.open)(file, { lazyEntries: true });
  let size = 0;
  let count = 0;
  await new Promise((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', async entry => {
      try {
        const name = entry.fileName.replace(/\/$/, '');
        const directory = entry.fileName.endsWith('/');
        const parts = name.split('/');
        const type = (entry.externalFileAttributes >>> 16) & 0xf000;
        if (++count > 20000 || (size += entry.uncompressedSize) > limit * 4
            || parts.some(part => !part || part === '.' || part === '..' || /[<>:"\\|?*\x00-\x1f]|[ .]$/.test(part)
              || /^(?:con|nul|prn|aux|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))
            || (type && type !== (directory ? 0x4000 : 0x8000))) {
          throw new Error('The ZIP contains an unsupported or unsafe entry.');
        }
        const target = path.join(root, ...parts);
        await fs.mkdir(directory ? target : path.dirname(target), { recursive: true });
        if (!directory) {
          const stream = await promisify(zip.openReadStream.bind(zip))(entry);
          await pipeline(stream, createWriteStream(target, { flags: 'wx' }));
        }
        zip.readEntry();
      } catch (error) {
        zip.close();
        reject(error);
      }
    });
    zip.readEntry();
  });
}

function repository(value) {
  if (typeof value !== 'string' || value.length > 200) throw new Error('Enter a GitHub repository URL.');
  const slug = value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$|\.git$/i, '');
  if (!repoPattern.test(slug) || slug.split('/').some(part => part === '.' || part === '..')) {
    throw new Error('Enter a GitHub repository URL.');
  }
  return slug;
}

function msysEnvironment(env) {
  const result = { ...env, MSYSTEM: 'MSYS' };
  for (const key of ['HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME']) {
    result[key] = result[key].replaceAll('\\', '/').replace(/^([a-z]):/i, (_, drive) => '/' + drive.toLowerCase());
  }
  return result;
}

function createTerminalTools(root) {
  const store = path.join(root, 'packages');
  const stateFile = path.join(root, 'installed.json');
  const home = path.join(root, 'home');
  const config = path.join(home, '.config');
  let busy = false;
  const ready = cleanRetiredPackages();

  async function state() {
    try {
      return JSON.parse(await fs.readFile(stateFile, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return { shell: '', items: [] };
      throw error;
    }
  }

  async function cleanRetiredPackages() {
    try {
      const { items } = await state();
      const installed = new Set(items.map(item => item.folder));
      for (const entry of await fs.readdir(store, { withFileTypes: true })) {
        if (entry.isDirectory() && /^[a-f0-9-]{36}(?:\.removed)?$/i.test(entry.name) && !installed.has(entry.name)) {
          await fs.rm(path.join(store, entry.name), { recursive: true, force: true }).catch(() => {});
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Could not clean up retired terminal packages:', error.message);
    }
  }

  async function save(next) {
    await fs.mkdir(root, { recursive: true });
    const temp = path.join(root, randomUUID() + '.json');
    try {
      await fs.writeFile(temp, JSON.stringify(next));
      await fs.rename(temp, stateFile);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }

  const executable = item => path.join(store, item.folder, item.executable);

  async function environment(items) {
    await fs.mkdir(config, { recursive: true });
    const env = { ...process.env };
    const inherited = env.Path || env.PATH || '';
    delete env.Path;
    const tools = items.filter(item => item.kind !== 'plugin').map(item => path.dirname(executable(item)));
    return { ...env, PATH: [...new Set(tools), inherited].join(path.delimiter),
      HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'),
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      XDG_CONFIG_HOME: config, XDG_DATA_HOME: path.join(home, '.local', 'share'),
      XDG_CACHE_HOME: path.join(home, '.cache'), XDG_STATE_HOME: path.join(home, '.local', 'state'),
      INPUTRC: path.join(home, '.inputrc'), _ZO_DATA_DIR: path.join(home, 'zoxide'),
      HISTFILE: path.join(home, '.bash_history'), MSYS2_PATH_TYPE: 'inherit', CHERE_INVOKING: '1' };
  }

  async function releases(value, kind) {
    const repo = repository(value);
    const isFish = kind === 'fish' && repo.toLowerCase() === 'msys2/msys2-installer';
    const response = await request('https://api.github.com/repos/' + repo + '/releases?per_page=8');
    const data = await response.json();
    return data.filter(release => !release.draft && !release.prerelease).flatMap(release =>
      release.assets.filter(asset => asset.size <= limit && (isFish
        ? /^msys2-base-x86_64-.*\.tar\.xz$/i.test(asset.name)
        : portableAsset.test(asset.name) && !/(?:aarch64|arm64|i686|x86-32|win32)/i.test(asset.name)))
        .map(asset => ({ id: asset.id, name: asset.name, version: release.tag_name, repo,
          url: asset.browser_download_url, digest: asset.digest })));
  }

  async function search(value) {
    if (typeof value !== 'string' || value.trim().length < 2 || value.length > 80) {
      throw new Error('Enter a package name to search GitHub.');
    }
    const query = encodeURIComponent(value.trim() + ' in:name archived:false');
    const response = await request('https://api.github.com/search/repositories?per_page=8&q=' + query);
    const result = await response.json();
    return result.items.map(item => ({ repo: item.full_name, description: item.description }));
  }

  async function exclusive(operation) {
    if (busy) throw new Error('Another Terminal Tools operation is running.');
    busy = true;
    try {
      await ready;
      return await operation();
    } finally { busy = false; }
  }

  async function install({ repo, asset, kind, name: displayName, program }) {
    return exclusive(async () => {
      repo = repository(repo);
      const known = catalog.find(item => item.repo.toLowerCase() === repo.toLowerCase());
      if (known) ({ kind, name: displayName, executable: program } = known);
      if (!['shell', 'tool', 'fish'].includes(kind) || !executablePattern.test(program)
          || typeof displayName !== 'string' || !displayName.trim() || displayName.length > 80) {
        throw new Error('Choose a package type and enter its executable name.');
      }
      const release = (await releases(repo, kind)).find(item => item.id === asset);
      if (!release || !release.url.toLowerCase().startsWith('https://github.com/' + repo.toLowerCase()
          + '/releases/download/')) {
        throw new Error('Choose an available portable release.');
      }
      await installPackage({ id: repo.toLowerCase(), name: displayName.trim(), kind, program,
        version: release.version, source: release.url }, async (archive, folder, env) => {
        await download(release.url, archive, release.digest);
        if (kind !== 'fish') return extractZip(archive, folder);
        await run('tar.exe', ['-xf', archive, '-C', folder], { windowsHide: true, timeout: 120000 });
        const bash = path.join(folder, 'msys64', 'usr', 'bin', 'bash.exe');
        const options = { cwd: folder, env: msysEnvironment(env), windowsHide: true, timeout: 600000 };
        const bashRun = command => run(bash, ['--login', '-c', command], options);
        await bashRun('pacman-key --init && pacman-key --populate msys2');
        // MSYS2 can close the first shell when its runtime is upgraded.
        await bashRun('pacman -Syu --noconfirm').catch(error => {
          if (error.killed || error.code !== 1) throw error;
        });
        await bashRun('pacman -Syu --noconfirm');
        await bashRun('pacman -S --needed --noconfirm fish');
      });
    });
  }

  async function installPackage(pkg, unpack) {
    const next = await state();
    const folder = randomUUID();
    const target = path.join(store, folder);
    const archive = path.join(root, folder + '.archive');
    await fs.mkdir(target, { recursive: true });
    let adopted = false;
    try {
      await unpack(archive, target, await environment(next.items));
      const candidates = (await fs.readdir(target, { recursive: true }))
        .filter(file => path.basename(file).toLowerCase() === pkg.program.toLowerCase());
      if (candidates.length !== 1) throw new Error('The package must contain exactly one ' + pkg.program + '.');
      const item = { id: pkg.id, name: pkg.name, kind: pkg.kind, version: pkg.version, source: pkg.source,
        folder, executable: candidates[0] };
      const env = await environment([...next.items.filter(entry => entry.id !== item.id), item]);
      const file = executable(item);
      const { stdout, stderr } = await run(file, ['--version'], { cwd: target, env, windowsHide: true, timeout: 15000 });
      item.detectedVersion = (stdout || stderr).trim().split(/\r?\n/)[0].slice(0, 160);
      next.items = [...next.items.filter(entry => entry.id !== item.id), item];
      await save(next);
      adopted = true;
    } finally {
      await fs.rm(archive, { force: true });
      if (!adopted) await fs.rm(target, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function importTool(file, kind) {
    return exclusive(async () => {
      const program = path.basename(file);
      if (!executablePattern.test(program) || !['shell', 'tool'].includes(kind)) {
        throw new Error('Select a portable Windows executable.');
      }
      await installPackage({ id: 'local:' + program.toLowerCase(), name: program, kind, program,
        version: '', source: 'Local executable' }, (_, target) => fs.copyFile(file, path.join(target, program)));
    });
  }

  async function setShell(id) {
    return exclusive(async () => {
      const next = await state();
      if (id !== '' && !next.items.some(item => item.id === id && ['shell', 'fish'].includes(item.kind))) {
        throw new Error('Choose an installed shell.');
      }
      next.shell = id;
      await save(next);
    });
  }

  async function uninstall(id) {
    return exclusive(async () => {
      const next = await state();
      const item = next.items.find(entry => entry.id === id);
      if (!item) throw new Error('This package is already removed.');
      const target = path.join(store, item.folder);
      const removed = target + '.removed';
      try {
        if (existsSync(target)) await fs.rename(target, removed);
      } catch {
        throw new Error('Close terminals using this package and try again.');
      }
      next.items = next.items.filter(entry => entry !== item);
      if (next.shell === id) next.shell = '';
      try {
        await save(next);
      } catch (error) {
        if (existsSync(removed)) await fs.rename(removed, target);
        throw error;
      }
      await fs.rm(removed, { recursive: true, force: true }).catch(() => {});
    });
  }

  async function launch(gitBash) {
    const { items, shell } = await state();
    const current = items.find(item => item.id === shell && existsSync(executable(item)))
      || (!gitBash && items.find(item => ['shell', 'fish'].includes(item.kind) && existsSync(executable(item))));
    const env = await environment(items);
    const zoxide = items.find(item => item.kind === 'tool' && path.basename(item.executable).toLowerCase() === 'zoxide.exe');
    if (zoxide) await fs.mkdir(env._ZO_DATA_DIR, { recursive: true });
    const fishConfig = path.join(config, 'fish', 'conf.d');
    await fs.mkdir(fishConfig, { recursive: true });
    const fishQuote = value => "'" + value.replaceAll('\\', '/').replaceAll("'", "\\'") + "'";
    const pluginStartup = items.filter(item => item.kind === 'plugin').flatMap(item => {
      const directory = fishQuote(path.join(store, item.folder, item.directory));
      return [
        'set -l plugin ' + directory,
        'set -p fish_function_path "$plugin/functions"',
        'set -p fish_complete_path "$plugin/completions"',
        'for script in "$plugin"/conf.d/*.fish; source "$script"; end'
      ];
    });
    await fs.writeFile(path.join(fishConfig, 'perona.fish'), [
      'if status is-interactive; stty susp undef 2>/dev/null; bind \\cz undo; bind \\cy redo; end',
      zoxide ? 'if type -q zoxide; zoxide init fish | source; end' : '',
      ...pluginStartup
    ].join('\n') + '\n');
    if (current) return { file: executable(current), args: [],
      env: current.kind === 'fish' ? msysEnvironment(env) : env, backend: current.name };
    if (!gitBash) throw new Error('Git Bash is unavailable. Install Git for Windows or select another shell in Settings.');
    env.PATH = [path.join(path.dirname(path.dirname(gitBash)), 'usr', 'bin'), env.PATH].join(path.delimiter);
    env.MSYSTEM = 'MINGW64';
    const rc = path.join(home, 'perona.bashrc');
    await fs.writeFile(rc, bashEditing +
      (zoxide ? 'if command -v zoxide >/dev/null; then eval "$(zoxide init bash)"; fi\n' : ''));
    return { file: gitBash, args: ['--noprofile', '--rcfile', rc.replaceAll('\\', '/'), '-i'], env, backend: 'Git Bash' };
  }

  async function installPlugin(value) {
    const slug = repository(value);
    return exclusive(async () => {
      const next = await state();
      if (!next.items.some(item => item.kind === 'fish')) throw new Error('Install Fish before adding plugins.');
      const id = 'fish-plugin:' + slug.toLowerCase();
      const folder = randomUUID();
      const target = path.join(store, folder);
      const archive = path.join(root, folder + '.archive');
      const source = 'https://api.github.com/repos/' + slug + '/zipball';
      let adopted = false;
      await fs.mkdir(target, { recursive: true });
      try {
        await download(source, archive);
        await extractZip(archive, target);
        const [directory] = await fs.readdir(target);
        if (!directory || !['functions', 'completions', 'conf.d'].some(name =>
          existsSync(path.join(target, directory, name)))) {
          throw new Error('This repository does not contain a supported Fish plugin layout.');
        }
        next.items = [...next.items.filter(item => item.id !== id),
          { id, name: slug, source, kind: 'plugin', folder, directory }];
        await save(next);
        adopted = true;
      } finally {
        await fs.rm(archive, { force: true });
        if (!adopted) await fs.rm(target, { recursive: true, force: true }).catch(() => {});
      }
    });
  }

  async function resetConfiguration() {
    return exclusive(async () => {
      const removed = path.join(root, randomUUID());
      if (!existsSync(home)) return;
      await fs.rename(home, removed);
      await fs.rm(removed, { recursive: true, force: true });
    });
  }

  return { list: async () => ({ ...await state(), catalog, busy }),
    releases, search, install, importTool, setShell, uninstall, launch, installPlugin, resetConfiguration,
    commandEnvironment: async () => environment((await state()).items),
    get busy() { return busy; } };
}

module.exports = { createTerminalTools };
