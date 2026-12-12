# Upskill Desk

Turn any training material into a staff quiz with the Claude you already pay for.
Claude writes the quiz. Upskill Desk sends each staff member a private link, grades them,
issues certificates and shows the manager who is behind.

**No AI inside.** Upskill Desk has no OpenAI, Anthropic or other AI keys or packages.
All the thinking and writing happens in the customer's own Claude, through MCP.

## Connect it to Claude (3 steps)

1. Log in to Upskill Desk and open **Connect Claude**. Copy your MCP link
   (it looks like `https://<your-app>/mcp/<your-key>`).
2. In Claude, go to **Settings → Connectors → Add custom connector**. Name it
   **Upskill Desk**, paste the link as the URL, and click **Add**.
3. In a new chat, turn on Upskill Desk in the tools menu and ask, for example:
   *"Make an 8-question quiz from this leave policy, assign it to everyone, due next Friday, and publish it."*

Test account: `demo@upskilldesk.app` / `demo1234`. It starts empty, so everything in it was created through Claude.

## What it does

| Area | Features |
|---|---|
| Quizzes | Claude creates them; multiple choice and true/false with explanations; editor; read-first summary; draft and live; duplicate; pass mark, tries allowed, shuffle, time limit |
| Team | Only the manager adds staff (one at a time, a pasted list, or through Claude); departments; removing someone turns their links off |
| Staff | Private link per person, no login; "My trainings" page; due dates that close the quiz; score and explanations; flag a confusing question; certificate |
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
| `PUBLIC_URL` | Optional: the app's public address, used in links |
| `SEED_DEMO` | Optional: `off` to skip creating the test account |

Tables are created automatically on first start.

## Stack

Node.js, Express, the official MCP TypeScript SDK, Postgres. Pages are rendered on the server with a little plain JavaScript; there is no build step.
