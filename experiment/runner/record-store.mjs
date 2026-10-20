import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const cellText = (value) => value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const csvCell = (value) => { const text = cellText(value); return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
function tableBody(file) {
  if (!fs.existsSync(file)) return '';
  const body = fs.readFileSync(file, 'utf8');
  if (body && !body.endsWith('\n')) throw new Error(`TABLE_PARTIAL_WRITE_REVIEW_REQUIRED: ${file}`);
  return body;
}
function appendDurably(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'a');
  try { fs.writeSync(fd, body); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
export function parseCsv(body) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === '"') {
      if (quoted && body[index + 1] === '"') { cell += '"'; index += 1; } else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if (char === '\n' && !quoted) { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (quoted || cell || row.length) throw new Error('CSV_PARTIAL_WRITE_REVIEW_REQUIRED');
  return rows;
}
export function appendUniqueCsv(file, fields, values, idField) {
  const body = tableBody(file);
  const rows = parseCsv(body);
  if (rows.length && JSON.stringify(rows[0]) !== JSON.stringify(fields)) throw new Error(`CSV_SCHEMA_CHANGED: ${file}`);
  const keyIndex = fields.indexOf(idField);
  const expected = values.map(cellText);
  const matching = rows.slice(1).filter((row) => row[keyIndex] === expected[keyIndex]);
  if (matching.length > 1 || matching.some((row) => JSON.stringify(row) !== JSON.stringify(expected))) throw new Error(`RECORD_CONFLICT: ${expected[keyIndex]}`);
  if (matching.length) return;
  appendDurably(file, (rows.length ? '' : fields.join(',') + '\n') + values.map(csvCell).join(',') + '\n');
}
export function appendUniqueRecord(directory, record, schema) {
  const file = path.join(directory, 'runs.jsonl');
  const rows = tableBody(file).split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const matching = rows.filter((row) => row.run_id === record.run_id);
  if (matching.length > 1 || matching.some((row) => JSON.stringify(row) !== JSON.stringify(record))) throw new Error(`RECORD_CONFLICT: ${record.run_id}`);
  const fields = Object.keys(schema.properties);
  // Check the CSV before adding to JSONL; a crash between appends is repaired idempotently.
  const csv = path.join(directory, 'runs.csv');
  const csvRows = parseCsv(tableBody(csv));
  if (csvRows.length && JSON.stringify(csvRows[0]) !== JSON.stringify(fields)) throw new Error('CSV_SCHEMA_CHANGED');
  if (!matching.length) appendDurably(file, JSON.stringify(record) + '\n');
  appendUniqueCsv(csv, fields, fields.map((field) => record[field]), 'run_id');
}

export function acquireCollectionLock(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const target = path.join(directory, 'process.lock');
  if (fs.existsSync(target)) {
    const previous = JSON.parse(fs.readFileSync(target, 'utf8'));
    let alive = true;
    try { process.kill(previous.pid, 0); } catch (error) { if (error.code === 'ESRCH') alive = false; }
    if (alive) throw new Error(`COLLECTION_LOCK_HELD: PID ${previous.pid}; não execute dois runners`);
    fs.renameSync(target, path.join(directory, `stale-lock-${Date.now()}-${crypto.randomUUID()}.json`));
  }
  const token = crypto.randomUUID();
  fs.writeFileSync(target, JSON.stringify({ pid: process.pid, token, createdAtUtc: new Date().toISOString() }) + '\n', { flag: 'wx' });
  return () => {
    if (fs.existsSync(target) && JSON.parse(fs.readFileSync(target, 'utf8')).token === token) fs.unlinkSync(target);
  };
}
