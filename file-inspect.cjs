const yauzl = require('yauzl');

const archiveLimit = 1000;
const archivePreviewLimit = 8 * 1024 * 1024;
const zipExtensions = new Set(['.zip', '.jar', '.apk', '.epub', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp']);
const mediaTypes = new Map([
  ['.pdf', 'application/pdf'],
  ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.flac', 'audio/flac'], ['.aac', 'audio/aac'],
  ['.oga', 'audio/ogg'], ['.ogg', 'audio/ogg'], ['.opus', 'audio/ogg'], ['.m4a', 'audio/mp4'],
  ['.mp4', 'video/mp4'], ['.m4v', 'video/mp4'], ['.mov', 'video/quicktime'],
  ['.webm', 'video/webm'], ['.ogv', 'video/ogg'], ['.mkv', 'video/x-matroska'],
  ['.avi', 'video/x-msvideo'], ['.mpeg', 'video/mpeg'], ['.mpg', 'video/mpeg']
]);

function inspectZip(file, requested) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (error, zip) => {
      if (error) { reject(error); return; }
      const entries = [];
      let index = 0;
      let done = false;
      const finish = (error, result) => {
        if (done) return;
        done = true;
        zip.close();
        if (error) reject(error);
        else resolve(result);
      };
      zip.on('error', finish);
      zip.on('end', () => {
        if (requested) finish(new Error('This entry is no longer in the archive. Reload the archive.'));
        else finish(null, { entries, truncated: false });
      });
      zip.on('entry', entry => {
        const number = index++;
        const name = entry.fileName;
        const directory = name.endsWith('/');
        const size = entry.uncompressedSize;
        const readable = !directory && size <= archivePreviewLimit && !(entry.generalPurposeBitFlag & 1)
          && [0, 8].includes(entry.compressionMethod);
        if (requested) {
          if (number !== requested.index) { zip.readEntry(); return; }
          if (requested.name !== name || !readable) {
            finish(new Error('This entry changed or cannot be previewed.'));
            return;
          }
          zip.openReadStream(entry, (error, stream) => {
            if (error) { finish(error); return; }
            const chunks = [];
            let length = 0;
            stream.on('data', chunk => {
              length += chunk.length;
              if (length > archivePreviewLimit) stream.destroy(new Error('Archive entry exceeds the preview limit.'));
              else chunks.push(chunk);
            });
            stream.on('error', finish);
            stream.on('end', () => finish(null, Buffer.concat(chunks, length)));
          });
          return;
        }
        entries.push({ index: number, name, directory, size, readable });
        if (entries.length === archiveLimit) finish(null, { entries, truncated: zip.entryCount > archiveLimit });
        else zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

function inspectSqlite(file) {
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    database.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    const schema = database.prepare(
      "SELECT type, name, substr(sql, 1, 1000) AS sql FROM sqlite_schema WHERE type IN ('table', 'view') LIMIT 51"
    ).all();
    const ordinary = new Set(database.prepare(
      "SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' AND name NOT LIKE 'sqlite_%'"
    ).all().map(row => row.name));
    const quote = name => '"' + name.replaceAll('"', '""') + '"';
    const lines = ['SQLite database · read only', ''];
    let samples = 0;
    for (const row of schema.slice(0, 50)) {
      lines.push(row.type.toUpperCase() + ' ' + row.name, row.sql || '');
      if (ordinary.has(row.name) && samples++ < 10) {
        try {
          const columns = database.prepare('SELECT name FROM pragma_table_xinfo(?) WHERE hidden=0 LIMIT 12').all(row.name);
          const fields = columns.map(({ name }) => {
            const column = quote(name);
            return "CASE typeof(" + column + ") WHEN 'blob' THEN '[binary data]' ELSE substr(CAST("
              + column + ' AS TEXT), 1, 240) END AS ' + column;
          });
          if (fields.length) {
            const rows = database.prepare('SELECT ' + fields.join(', ') + ' FROM main.' + quote(row.name) + ' LIMIT 5').all();
            lines.push('Sample rows:', ...(rows.length ? rows.map(record => JSON.stringify(record)) : ['(empty)']));
          }
        } catch { lines.push('Sample rows unavailable.'); }
      }
      lines.push('');
    }
    if (schema.length > 50) lines.push('Showing the first 50 tables and views.');
    return lines.join('\n');
  } finally {
    database.close();
  }
}

function binaryPreview(bytes) {
  const sample = bytes.subarray(0, 4096);
  const rows = [];
  for (let offset = 0; offset < sample.length; offset += 16) {
    const chunk = sample.subarray(offset, offset + 16);
    const hex = Array.from(chunk, byte => byte.toString(16).padStart(2, '0')).join(' ');
    const ascii = Array.from(chunk, byte => byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.').join('');
    rows.push(offset.toString(16).padStart(8, '0') + '  ' + hex.padEnd(47) + '  ' + ascii);
  }
  return 'Binary preview · first ' + sample.length + ' bytes\n\n' + rows.join('\n');
}

module.exports = { archiveLimit, mediaTypes, zipExtensions, inspectZip, inspectSqlite, binaryPreview };
