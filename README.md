# Upskill Desk

Turn any training material into a staff quiz with the Claude you already pay for.
Claude writes the quiz. Upskill Desk sends each staff member a private link, grades them,
issues certificates and shows the manager who is behind.

**No AI inside.** Upskill Desk has no OpenAI, Anthropic or other AI keys or packages.
All the thinking and writing happens in the customer's own Claude, through MCP.

## Try it live

| | |
|---|---|
| App | https://upskill-desk.onrender.com |
| Test login | `demo@upskilldesk.app` / `demo1234` (or click **Use the test account**) |
| MCP link (test account) | `https://upskill-desk.onrender.com/mcp/Am36zz0e5ri8czLn5za4gB8W48xtucY2` |

The app runs on a free plan, so the very first visit after a quiet spell can take up to a minute.
The test account starts empty: everything in it was created through Claude.

## Connect it to Claude (3 steps)

1. Copy the MCP link above. For your own account, log in, open **Connect Claude** and copy the link shown there.
2. In Claude, go to **Settings → Connectors → Add custom connector**. Name it
   **Upskill Desk**, paste the link as the URL, and click **Add**.
3. In a new chat, turn on Upskill Desk in the tools menu and ask, for example:
   *"Make an 8-question quiz from this leave policy, assign it to everyone, due next Friday, and publish it."*
   Then open the app: the quiz is there, ready to edit.

## What it does

| Area | Features |
|---|---|
| Quizzes | Claude creates them; multiple choice and true/false with explanations; editor; read-first summary; draft and live; duplicate; pass mark, tries allowed, shuffle, time limit |
| Team | Only the manager adds staff (one at a time, a pasted list, or through Claude); departments; removing someone turns their links off |
| Staff | One login page for everyone: staff use their work email + a password they create from the private link the manager sends (or just the link); "My trainings" page; due dates that close the quiz; score, right answers and explanations shown after the due date ends (the manager sees results at once; can be switched off per quiz); flag a confusing question; certificate |
| Email | Each person is emailed their private link when a live quiz is assigned, and reminded 12 hours before the due date ends if they haven't passed (replies go to the manager) |
| Manager | Dashboard with completion by quiz and department; results with filters; due date changes; hardest questions and flags; compliance report; CSV export |

## MCP tools

`create_quiz`, `list_quizzes`, `get_quiz`, `update_quiz`, `update_question`, `publish_quiz`, `duplicate_quiz`,
`add_employees`, `remove_employee`, `list_team`, `assign_quiz`, `get_results`, `get_question_stats`,
`get_overdue`, `get_overview`.

Endpoint: `POST /mcp/<manager key>` (stateless Streamable HTTP). Each manager's key only reaches their own data.

## Run it locally

```bash
npm install
npm start          # http://localhost:3000
```

With no `DATABASE_URL` set, it uses an embedded Postgres stored in `./data`.

## Deploy

| Setting | Value |
|---|---|
| Build command | `npm install` |
| Start command | `npm start` |
| `DATABASE_URL` | Postgres connection string (for example from Neon) |
| `PUBLIC_URL` | The app's public address, used in links and emails (e.g. `https://upskill-desk.onrender.com`) |
| `BREVO_API_KEY` | Optional: turns on staff emails (a free Brevo account allows 300 a day) |
| `MAIL_FROM` | With `BREVO_API_KEY`: the sender address you verified in Brevo |
| `APP_TZ` | Optional: time zone for due dates, default `Asia/Kolkata` |
| `SEED_DEMO` | Optional: `off` to skip creating the test account |

Tables are created automatically on first start. Paste `DATABASE_URL` without surrounding quotes.

The live app runs on a Render free web service with Neon Postgres, both in Singapore.

## Stack

Node.js, Express, the official MCP TypeScript SDK, Postgres. Pages are rendered on the server with a little plain JavaScript; there is no build step.
