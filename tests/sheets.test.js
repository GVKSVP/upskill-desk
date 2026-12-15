// Reading staff lists from CSV files (the same reader handles .xlsx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDbEnv } from './helpers.js';

freshDbEnv();
const { readStaffFile } = await import('../src/sheets.js');
const csv = (text) => Buffer.from(text, 'utf8');

test('reads a CSV with a header row, in any column order', () => {
  const r = readStaffFile(csv('Department,Email,Full Name\nSales,Asha@Test.dev,Asha Rao\nOps,ben@test.dev,Ben Lee\n'), 'team.csv');
  assert.deepEqual(r.people, [
    { name: 'Asha Rao', email: 'asha@test.dev', department: 'Sales' },
    { name: 'Ben Lee', email: 'ben@test.dev', department: 'Ops' },
  ]);
  assert.equal(r.skipped.length, 0);
});

test('joins first and last name columns', () => {
  const r = readStaffFile(csv('First name,Last name,E-mail\nAsha,Rao,asha@test.dev\n'));
  assert.equal(r.people[0].name, 'Asha Rao');
});

test('works without a header by finding the email column', () => {
  const r = readStaffFile(csv('Asha Rao,asha@test.dev,Sales\n'));
  assert.deepEqual(r.people, [{ name: 'Asha Rao', email: 'asha@test.dev', department: 'Sales' }]);
});

test('skips rows without a name or a valid email, and handles quoted commas', () => {
  const r = readStaffFile(csv('Name,Email\n"Rao, Asha",asha@test.dev\nNo Email,\n,someone@test.dev\n'));
  assert.deepEqual(r.people.map((p) => p.name), ['Rao, Asha']);
  assert.equal(r.skipped.length, 2);
});

test('rejects empty files and old .xls files with a clear message', () => {
  assert.throws(() => readStaffFile(Buffer.alloc(0)), /empty/);
  assert.throws(() => readStaffFile(csv('just,text\n'), 'old.xls'), /\.xls files aren’t supported/);
});
