# Upskill Desk: 5-minute pitch script

Read it aloud once with a timer. Target **4:40**, to leave a safety margin under 5:00.
Lines in *italics* are what to show on screen. Fill in every `[blank]` with your own facts.

---

## 1. Who you are (0:00–0:45)

> Hi, I'm **[your name]**, founder of Upskill Desk.
> I'm **[your role or studies, e.g. "a final-year computer science student" / "a product engineer with X years at Y"]**.
> **[One line on what you've built or shipped before.]**
> I care about **[one line on why training or HR tools matter to you, e.g. something you saw at a job or internship]**.

*Show: your face, then the Upskill Desk landing page.*

## 2. Your best work (0:45–1:15)

> The thing I'm proudest of is **[project name]**. **[What it did]**, and it reached **[a real number: users, downloads, revenue, time saved, ranking]**.

*Show: a screenshot, link or chart as proof. Only use a number you can back up.*

## 3. Why this business will win (1:15–2:15)

> Every company has policies, safety rules and SOPs that staff must know. Today, managers send a PDF and hope people read it. When an auditor or a customer asks for proof, they have none.
>
> Upskill Desk fixes that. A manager gives Claude any training material, a policy, a handbook, or even just a topic, and Claude writes a quiz with a short lesson. Upskill Desk sends each staff member their own private link, grades them, issues a certificate, and shows the manager who's done, who's behind and who's overdue.
>
> **Why not just Claude?** Claude can write a great quiz, but it can't send it to 50 people, collect their answers after the chat ends, grade them, chase the ones who are late, or hand an auditor a report. That's the part Upskill Desk does.
>
> And because Claude does all the writing on the customer's own plan, Upskill Desk has **no AI inside** and pays nothing for AI. That's why it can be cheap.

*Show: the dashboard with completion numbers, then the compliance report.*

## 4. Demo (2:15–4:00)

Prepare before recording: the test account open in one tab, Claude with the Upskill Desk connector on in another, and a short policy text ready to paste (about 10 lines).

1. **Claude (0:30).** Paste the policy and type:
   *"Make a 6-question quiz from this policy with a short read-first summary, pass mark 80%. Add Priya Sharma, priya@example.com, Sales, and Rahul Mehta, rahul@example.com, Warehouse. Assign it to everyone due next Friday and publish it."*
   Say: *"Claude is reading the policy and writing the quiz. My app has no AI; it's receiving the result through MCP."*
2. **The app (0:20).** Refresh the dashboard. The quiz is there, live and assigned to 2 people.
3. **Edit (0:20).** Open the quiz, change one question's wording and the right answer, and click **Save**. Say: *"The manager is always in control."*
4. **Staff view (0:25).** On the People tab, click **Copy link** for Priya and open it in a private window. Read the summary, answer, and submit. Show the score, the explanations and the certificate. Flag one question as confusing.
5. **Access check (0:05).** Change one letter in the link: *"Ask your manager for access."* Only added staff can take it.
6. **Back to Claude (0:15).** Type: *"Which questions are people getting wrong, and were any flagged? Rewrite the confusing one."* Show Claude reading the stats and fixing the question.

## 5. The money (4:00–4:45)

> **Cost to run:** hosting and the database are free today. At scale, it's a paid hosting plan and a paid database plan, around **[check today's Render and Neon prices, roughly $25–30]** a month in total, shared across every customer. That's well under $1 per customer, and zero AI cost, because the customer's Claude does the AI work.
>
> **Price:** **[your price, e.g. "free for up to 10 staff, then $2 per staff member per month"]**. A 50-person company pays **[e.g. $100 a month]**, less than one hour of a trainer's time.
>
> **First 100 customers:** **[pick the 2–3 you'd really do, e.g.]** direct outreach to HR and operations managers at small logistics companies, clinics and restaurants, which have safety and compliance rules; free quiz templates for common policies that bring people in; and listing Upskill Desk wherever Claude connectors are shared.
>
> **After 1 year:** **[your goal, e.g. "100 paying companies, about 5,000 staff"]**. **After 3 years:** **[your goal, e.g. "the standard way small teams prove training, with integrations into HR tools"]**.

Say these as goals, not as facts.

---

## Before you hit record
- [ ] App is deployed and the Render address works on your phone
- [ ] UptimeRobot monitor is green (so Claude doesn't wait for a cold start)
- [ ] The Claude connector uses the **Render** MCP link, not the old tunnel
- [ ] The test account is empty, or holds only what you're about to create
- [ ] One rehearsal of the demo, start to finish

## What to submit
1. **Video link**, 5 minutes or less
2. **Live app:** `https://<your-render-name>.onrender.com`, with test login `demo@upskilldesk.app` / `demo1234`
3. **MCP link** plus the 3 steps from the README's "Connect it to Claude" section
