const { net, protocol } = require('electron');
const { randomUUID } = require('node:crypto');
const { open } = require('node:fs/promises');
const { Readable } = require('node:stream');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const media = new Map();

function fileMediaUrl(resolve, type) {
  if (media.size >= 512) media.delete(media.keys().next().value);
  const token = randomUUID();
  media.set(token, { resolve, type });
  return 'perona://media/' + token;
}

async function serveMedia(request, token) {
  const entry = media.get(token);
  if (!entry || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 });
  let file;
  try {
    file = await open(await entry.resolve(), 'r');
    const stat = await file.stat();
    if (!stat.isFile()) return new Response(null, { status: 404 });
    const size = stat.size;
    const headers = {
      'Content-Type': entry.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox"
    };
    if (entry.type === 'application/pdf') {
      headers['Access-Control-Allow-Origin'] = 'perona://app';
      headers['Access-Control-Expose-Headers'] = 'Accept-Ranges, Content-Range';
    }
    let start = 0, end = size - 1, status = 200;
    const range = request.headers.get('range');
    if (range && request.method === 'GET') {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match && (match[1] || match[2])) {
        start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
        end = match[1] && match[2] ? Math.min(end, Number(match[2])) : end;
      }
      if (!match || !match[1] && !match[2] || !Number.isSafeInteger(start) || start > end) {
        return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
      }
      status = 206;
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
    }
    headers['Content-Length'] = String(end - start + 1);
    if (!size || request.method === 'HEAD') return new Response(null, { status, headers });
    const stream = file.createReadStream({ start, end });
    file = undefined; // The stream owns the handle after this point.
    return new Response(Readable.toWeb(stream), { status, headers });
  } catch {
    return new Response(null, { status: 404 });
  } finally {
    await file?.close().catch(() => {});
  }
}

const assets = new Set([
  'index.html', 'startup.html', 'style.css', 'renderer.js', 'workspace.js', 'dock.js', 'dock-model.js', 'editor.js', 'tools.js', 'git.js', 'settings.js',
  'perona.png', 'codex-logo.png', 'claude-logo.png', 'monaco-worker.js', 'perona-pet.js', 'terminal-ui.js',
  'terminal-tools-ui.js', 'pdf-preview.js', 'file-navigation.js', 'python-ui.js'
]);

protocol.registerSchemesAsPrivileged([{
  scheme: 'perona',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true, stream: true }
}]);

function registerInterface(root) {
  protocol.handle('perona', request => {
    const url = new URL(request.url);
    if (url.hostname === 'media') return serveMedia(request, url.pathname.slice(1));
    const relative = decodeURIComponent(url.pathname.slice(1));
    const dependencies = /^(?:node_modules\/@xterm\/(?:xterm|addon-fit)\/(?:css|lib)\/|node_modules\/monaco-editor\/min\/vs\/|node_modules\/pdfjs-dist\/(?:build\/(?:pdf|pdf\.worker)\.mjs$|cmaps\/|standard_fonts\/|wasm\/)|node_modules\/(?:marked\/lib\/marked\.esm\.js|dompurify\/dist\/purify\.es\.mjs|papaparse\/papaparse\.min\.js)$)/;
    if (url.hostname !== 'app' || relative.includes('\\') || relative.split('/').some(part => part === '..')
        || (!assets.has(relative) && !dependencies.test(relative))) {
      return new Response(null, { status: 404 });
    }
    return net.fetch(pathToFileURL(path.join(root, relative)).href);
  });
}

module.exports = { registerInterface, fileMediaUrl };
