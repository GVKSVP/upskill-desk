# Upskill Desk

[![Tests](https://github.com/GVKSVP/upskill-desk/actions/workflows/test.yml/badge.svg)](https://github.com/GVKSVP/upskill-desk/actions/workflows/test.yml)

Turn any training material into a staff quiz with the Claude you already pay for.
Claude writes the quiz. Upskill Desk sends each staff member a private link, grades them,
issues certificates and shows the manager who is behind.

**No AI inside.** Upskill Desk has no OpenAI, Anthropic or other AI keys or packages.
All the thinking and writing happens in the customer's own Claude, through MCP.

## Try it live

| | |
|---|---|
| App | https://upskill-desk.onrender.com |
| Test login | `demo@upskilldesk.app` / `demo1234` (type it into the Log in box on the home page) |
| MCP server (sign in) | `https://upskill-desk.onrender.com/mcp`: Claude opens a sign-in window; use the test login |
| MCP link (no sign-in) | `https://upskill-desk.onrender.com/mcp/Am36zz0e5ri8czLn5za4gB8W48xtucY2` (test account) |

The app runs on a free plan, so the very first visit after a quiet spell can take up to a minute.
The test account starts empty: everything in it was created through Claude.

## Connect it to Claude (3 steps)

1. In Claude, go to **Settings → Connectors → Add custom connector**. Name it **Upskill Desk** and paste
   `https://upskill-desk.onrender.com/mcp` as the URL. Click **Add**, then **Connect**.
2. An Upskill Desk sign-in window opens. Sign in with the test login (or your own manager account) and click
   **Allow**. Claude now works in that workspace only. (Prefer no sign-in? Use the MCP link from the table instead.)
3. In a new chat, turn on Upskill Desk in the tools menu and ask, for example:
   *"Make an 8-question quiz from this leave policy, assign it to everyone, due next Friday, and publish it."*
   Then open the app: the quiz is there, ready to edit.

Sign-in follows the MCP authorization standard (OAuth 2.1 with PKCE and dynamic client registration).
Tokens are stored only as hashes, expire after an hour and are refreshed automatically; a manager can
disconnect Claude from the **Connect Claude** page.

## What it does

| Area | Features |
|---|---|
| Quizzes | Claude creates them; multiple choice and true/false with explanations; editor; read-first summary; draft and live; duplicate; pass mark, tries allowed, shuffle, time limit |
| Team | Only the manager adds staff (one at a time, a pasted list, an uploaded Excel `.xlsx` or `.csv` file with Name, Email and Department columns, or through Claude); departments; removing someone turns their links off |
| Staff | One login page for everyone: staff use their work email + a password they create from the private link the manager sends (or just the link); "My trainings" page; due dates that close the quiz; score, right answers and explanations shown after the due date ends (the manager sees results at once; can be switched off per quiz); flag a confusing question; certificate |
| Email | Each person is emailed their private link when a live quiz is assigned, reminded 12 hours before the due date ends if they haven't passed, and sent their own result with every answer once it ends (replies go to the manager). The manager gets one report per quiz after the due date: marks, who completed it, everyone's feedback, and an Excel workbook |
| Feedback | Right after submitting, staff rate the quiz, say how hard it was and leave a comment; the manager sees it live on the quiz's **Feedback** tab, and Claude can read it through `get_results` |
| Manager | Dashboard with completion by quiz and department; results with filters; due date changes; hardest questions and flags; compliance report; Excel and CSV export; open pages update by themselves within seconds when staff submit |
| Look | Light and dark mode on every page: follows the device setting, with a toggle in the top bar that each browser remembers |

## MCP tools

`create_quiz`, `list_quizzes`, `get_quiz`, `update_quiz`, `update_question`, `publish_quiz`, `duplicate_quiz`,
`add_employees`, `remove_employee`, `list_team`, `assign_quiz`, `get_results`, `get_question_stats`,
`get_overdue`, `get_overview`.

Endpoints (stateless Streamable HTTP): `POST /mcp` with a sign-in token, or `POST /mcp/<manager key>`. Either way, a manager only reaches their own data.

## Run it locally

```bash
npm install
npm start          # http://localhost:3000
```

With no `DATABASE_URL` set, it uses an embedded Postgres stored in `./data`.

## Tests

```bash
npm test
```

32 tests run with Node's built-in test runner, each file against its own throwaway embedded Postgres,
so they never touch a real database. They cover grading and re-grading, results held until the due date,
the dashboard counts, staff import from CSV, one manager being unable to reach another's data, and the
live server's login, staff links and OAuth-protected MCP endpoint. GitHub Actions runs them on every push.

## Deploy

| Setting | Value |
|---|---|
| Build command | `npm install` |
| Start command | `npm start` |
| `DATABASE_URL` | Postgres connection string (for example from Neon) |
| `PUBLIC_URL` | The app's public address, used in links and emails (e.g. `https://upskill-desk.onrender.com`) |
| `BREVO_API_KEY` | Optional: turns on staff emails (a free Brevo account allows 300 a day) |
| `MAIL_FROM` | With `BREVO_API_KEY`: the sender address you verified in Brevo |
| `KEEP_AWAKE` | Optional: on Render, while people are using the app it visits its own `/health` every 10 minutes so the free plan doesn't put it to sleep; after 1 hour with no visits it stops and the app can sleep. Set `off` to stop this, or `KEEP_AWAKE_MINUTES` to change the hour |
| `APP_TZ` | Optional: time zone for due dates, default `Asia/Kolkata` |
| `SEED_DEMO` | Optional: `off` to skip creating the test account |

Tables are created automatically on first start. Paste `DATABASE_URL` without surrounding quotes.

The live app runs on a Render free web service with Neon Postgres, both in Singapore.

## Stack

Node.js, Express, the official MCP TypeScript SDK, Postgres. Pages are rendered on the server with a little plain JavaScript; there is no build step.

## How it's built

All business rules live in one service layer (`src/services.js`). The MCP tools (`src/mcp.js`) and the
web app (`src/routes-*.js`) both call it, so a quiz edited by Claude and one edited by a person follow
exactly the same validation. For example, changing an answer key re-grades past submissions either way.

| Part | Where |
|---|---|
| MCP server, 15 tools | `src/mcp.js` |
| OAuth 2.1 sign-in for Claude | `src/oauth.js` |
| Business rules and grading | `src/services.js` |
| Manager pages / staff pages | `src/routes-manager.js`, `src/routes-staff.js` |
| Excel and CSV import (no libraries) | `src/sheets.js` |
| Automatic emails | `src/reminders.js`, `src/mailer.js` |
| After-deadline reports and Excel writer (no libraries) | `src/reports.js`, `src/xlsx.js` |
| Waking the sleeping free server for emails | `.github/workflows/wake.yml` |

## Roadmap

- [ ] **Question pools:** each person gets a random draw from a larger bank, so answers can't be shared.
- [ ] **Slack and Microsoft Teams reminders** alongside email.
- [ ] **Recurring training:** re-assign compliance quizzes every 6 or 12 months automatically.
- [ ] **Several managers per company** with roles (owner, manager, viewer) and a shared team.
- [ ] **Paid Team plan:** billing per active staff member after the first 10.
- [ ] **Exports for auditors:** PDF compliance report and an HR-system friendly CSV.

## License

[MIT](LICENSE)
