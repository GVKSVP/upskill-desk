// Reads a staff list from an Excel (.xlsx) or CSV file, with no extra libraries:
// an .xlsx file is a zip of XML files, which Node's built-in zlib can open.
import zlib from 'node:zlib';
import { UserError } from './services.js';

const MAX_ROWS = 2000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ---------- zip ---------- */

function unzip(buf) {
  // Find the "end of central directory" record (it sits in the last 64 KB).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new UserError('That file doesn’t look like an Excel file. Save it as .xlsx or .csv and try again.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), realSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    files.set(name, { method, size, realSize, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return (name) => {
    const f = files.get(name);
    if (!f) return null;
    if (f.realSize > 50 * 1024 * 1024) throw new UserError('That spreadsheet is too big.');
    const start = f.local + 30 + buf.readUInt16LE(f.local + 26) + buf.readUInt16LE(f.local + 28);
    const data = buf.subarray(start, start + f.size);
    if (f.method === 0) return data.toString('utf8');
    if (f.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: 50 * 1024 * 1024 }).toString('utf8');
    throw new UserError('This Excel file uses a format we can’t read. Save it again as .xlsx or .csv.');
  };
}

/* ---------- xlsx ---------- */

const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k[0] === '#') return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[k];
});
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

function readXlsx(buf) {
  const get = unzip(buf);
  // The first sheet, in the order the workbook lists them.
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = get('xl/workbook.xml'), rels = get('xl/_rels/workbook.xml.rels');
  const firstId = wb?.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  if (firstId && rels) {
    const target = rels.match(new RegExp(`<Relationship\\b[^>]*Id="${firstId}"[^>]*Target="([^"]+)"`))?.[1]
      || rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${firstId}"`))?.[1];
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  }
  const sheet = get(sheetPath);
  if (!sheet) throw new UserError('Couldn’t find a sheet in that file.');
  const shared = [...(get('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="([^"]+)"/)?.[1];
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let val = '';
      if (type === 's') val = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') val = texts(inner);
      else if (v != null) val = unxml(v);
      row[ref ? colIndex(ref) : row.length] = val.trim();
    }
    rows.push(Array.from(row, (x) => x ?? ''));
    if (rows.length > MAX_ROWS + 1) break;
  }
  return rows;
}

/* ---------- csv ---------- */

function readCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
      if (rows.length > MAX_ROWS + 1) break;
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

/* ---------- columns ---------- */

const HEAD = {
  name: /^(full\s*name|name|employee(\s*name)?|staff(\s*name)?|person|participant)$/i,
  first: /^(first\s*name|given\s*name|first)$/i,
  last: /^(last\s*name|surname|family\s*name|last)$/i,
  email: /^(e-?mail(\s*address|\s*id)?|mail|work\s*email|official\s*email)$/i,
  department: /^(dept\.?|department|team|division|function|unit)$/i,
};

// Turns raw rows into people. Works with or without a header row, in any column order.
export function toPeople(rows) {
  rows = rows.filter((r) => r.some((x) => String(x).trim()));
  if (!rows.length) throw new UserError('That file is empty.');
  const head = rows[0].map((x) => String(x).trim());
  const find = (re) => head.findIndex((h) => re.test(h));
  let col = { name: find(HEAD.name), first: find(HEAD.first), last: find(HEAD.last), email: find(HEAD.email), department: find(HEAD.department) };
  let body = rows.slice(1);
  if (col.email < 0) {
    // No header: guess. The email column is the one with an @; name is the first other column, department the next.
    body = rows;
    const width = Math.max(...rows.map((r) => r.length));
    const at = Array.from({ length: width }, (_, i) => rows.filter((r) => EMAIL.test(String(r[i] || '').trim())).length);
    const e = at.indexOf(Math.max(...at));
    if (!at[e]) throw new UserError('No email addresses found. The file needs a column of emails (and ideally Name and Department columns).');
    const others = Array.from({ length: width }, (_, i) => i).filter((i) => i !== e);
    col = { name: others[0] ?? -1, first: -1, last: -1, email: e, department: others[1] ?? -1 };
  }
  const people = [], skipped = [];
  const cell = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '');
  for (const r of body.slice(0, MAX_ROWS)) {
    const email = cell(r, col.email).toLowerCase();
    const name = cell(r, col.name) || [cell(r, col.first), cell(r, col.last)].filter(Boolean).join(' ');
    if (!EMAIL.test(email) || !name) { skipped.push(r.filter(Boolean).join(', ').slice(0, 80)); continue; }
    people.push({ name: name.slice(0, 120), email, department: cell(r, col.department).slice(0, 80) });
  }
  return { people, skipped, truncated: body.length > MAX_ROWS };
}

export function readStaffFile(buf, filename = '') {
  if (!buf?.length) throw new UserError('That file is empty.');
  const isZip = buf.readUInt32LE(0) === 0x04034b50;
  if (/\.xls$/i.test(filename) && !isZip) throw new UserError('Old .xls files aren’t supported. In Excel, use Save As → Excel Workbook (.xlsx) or CSV.');
  const rows = isZip ? readXlsx(buf) : readCsv(buf.toString('utf8'));
  return toPeople(rows);
}
