// Each test file runs in its own process with its own throwaway database (PGlite in a temp folder),
// so tests never touch a real database and can run in parallel.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function freshDbEnv() {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = mkdtempSync(join(tmpdir(), 'upskill-test-'));
  return process.env.PGLITE_DIR;
}

export const daysFromNow = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
