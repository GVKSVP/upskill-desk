// Database: real Postgres when DATABASE_URL is set (production),
// otherwise an embedded Postgres (PGlite) stored in ./data so it runs locally with no setup.
import pg from 'pg';
import { TZ } from './time.js';

let run;

const SCHEMA = [
  `create table if not exists managers(
    id serial primary key, email text unique not null, name text not null,
    company text not null default '', password_hash text not null,
    api_key text unique not null, created_at timestamptz default now())`,
  `create table if not exists sessions(
    token text primary key, manager_id int not null references managers(id) on delete cascade,
    created_at timestamptz default now())`,
  `create table if not exists departments(
    id serial primary key, manager_id int not null references managers(id) on delete cascade,
    name text not null, unique(manager_id, name))`,
  `create table if not exists employees(
    id serial primary key, manager_id int not null references managers(id) on delete cascade,
    department_id int references departments(id) on delete set null,
    name text not null, email text not null, token text unique not null,
    active boolean not null default true, created_at timestamptz default now(),
    unique(manager_id, email))`,
  `create table if not exists quizzes(
    id serial primary key, manager_id int not null references managers(id) on delete cascade,
    title text not null, description text not null default '', summary text not null default '',
    pass_mark int not null default 70, status text not null default 'draft',
    max_attempts int not null default 0, shuffle boolean not null default false,
    time_limit_min int, created_at timestamptz default now(), updated_at timestamptz default now())`,
  `create table if not exists questions(
    id serial primary key, quiz_id int not null references quizzes(id) on delete cascade,
    position int not null, type text not null default 'mcq', text text not null,
    options jsonb not null, correct int not null, explanation text not null default '')`,
  `create table if not exists assignments(
    id serial primary key, quiz_id int not null references quizzes(id) on delete cascade,
    employee_id int not null references employees(id) on delete cascade,
    due_date text, created_at timestamptz default now(), unique(quiz_id, employee_id))`,
  `create table if not exists attempts(
    id serial primary key, assignment_id int not null references assignments(id) on delete cascade,
    started_at timestamptz default now(), submitted_at timestamptz,
    score int, correct_count int, total int, passed boolean, answers jsonb)`,
  `create table if not exists flags(
    id serial primary key, question_id int not null references questions(id) on delete cascade,
    employee_id int references employees(id) on delete set null,
    note text not null default '', resolved boolean not null default false,
    created_at timestamptz default now())`,
  `alter table assignments add column if not exists invited_at timestamptz`,
  `alter table assignments add column if not exists reminded_at timestamptz`,
  `alter table employees add column if not exists password_hash text`,
  `alter table quizzes add column if not exists results_after_due boolean not null default true`,
  `create table if not exists staff_sessions(
    token text primary key, employee_id int not null references employees(id) on delete cascade,
    created_at timestamptz default now())`,
  // Claude's sign-in (OAuth): registered apps, one-time codes, and tokens (stored only as hashes)
  `create table if not exists oauth_clients(
    client_id text primary key, info jsonb not null, created_at timestamptz default now())`,
  `create table if not exists oauth_codes(
    code_hash text primary key, client_id text not null, manager_id int not null references managers(id) on delete cascade,
    code_challenge text not null, redirect_uri text not null, resource text, scopes text not null default '',
    expires_at timestamptz not null, used boolean not null default false)`,
  `create table if not exists oauth_tokens(
    token_hash text primary key, kind text not null, client_id text not null,
    manager_id int not null references managers(id) on delete cascade, scopes text not null default '', resource text,
    expires_at timestamptz not null, created_at timestamptz default now())`,
  // When each person's report and the manager's report went out. Quizzes that closed before this
  // feature existed are marked as done, so nobody gets a surprise email about an old quiz.
  `do $$ begin
    if not exists (select 1 from information_schema.columns where table_schema=current_schema() and table_name='assignments' and column_name='reported_at') then
      alter table assignments add column reported_at timestamptz, add column manager_report_at timestamptz;
      update assignments set reported_at=now(), manager_report_at=now() where due_date < to_char(now() at time zone '${TZ.replace(/'/g, "''")}', 'YYYY-MM-DD');
    end if; end $$`,
  `create table if not exists feedback(
    id serial primary key, assignment_id int not null unique references assignments(id) on delete cascade,
    rating int not null, difficulty text not null default '', comment text not null default '',
    updated_at timestamptz not null default now())`,
  `create index if not exists idx_assign_emp on assignments(employee_id)`,
  `create index if not exists idx_attempt_assign on attempts(assignment_id)`,
  `create index if not exists idx_q_quiz on questions(quiz_id)`,
];

export async function initDb() {
  if (process.env.DATABASE_URL) {
    // TLS with full certificate checks (Neon's certificates are publicly trusted). sslmode is
    // dropped from the URL so this setting is the only one in charge. PGSSL=off is for local Postgres.
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.delete('sslmode');
    const pool = new pg.Pool({
      connectionString: url.toString(),
      ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: true },
      max: 5,
    });
    run = (text, params) => pool.query(text, params);
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const { mkdirSync } = await import('node:fs');
    const dir = process.env.PGLITE_DIR || './data/pg';
    mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    await db.waitReady;
    run = (text, params) => db.query(text, params);
  }
  await migrate();
}

// Safe to run on every start: each statement only adds what is missing.
export async function migrate() {
  for (const stmt of SCHEMA) await run(stmt);
}

export const query = (text, params = []) => run(text, params);
export const all = async (text, params) => (await run(text, params)).rows;
export const one = async (text, params) => (await run(text, params)).rows[0] || null;
// jsonb parameters must be sent as JSON text: pg would turn JS arrays into Postgres arrays.
export const json = (v) => JSON.stringify(v);
