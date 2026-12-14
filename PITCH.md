# Upskill Desk: 5-minute pitch script

Read it aloud once with a timer. Target **4:40**, to leave a safety margin under 5:00.
Lines in *italics* are what to show on screen. Everything else is ready to read aloud as written.

---

## 1. Who you are (0:00–0:45)

> Hi, I'm **Vishnu**, and I'm the founder of Upskill Desk.
> I like building tools that take boring, repeated work off people's plates.
> And training is one of the most repeated jobs in any company. Every new hire and every policy change means someone has to explain the rules, then chase people to prove they actually learned them.
> Most of the time that "proof" is a PDF in an email and a hope that people read it. I wanted to fix that.

*Show: your face, then the Upskill Desk home page.*

## 2. Your best work (0:45–1:15)

> The work I'm proudest of is the one you're about to see. In about 24 hours, I took Upskill Desk from an idea to a live product:
> a web app for managers and staff, **15 tools** that Claude can use, a proper sign-in so each company's Claude only ever sees its own data, a private link for every staff member, Excel upload, automatic grading and certificates, and email reminders.
> It's live right now at **upskill-desk.onrender.com**, and you can log in with the test account.

*Show: the live app in the browser, then the Connect Claude page.*

## 3. Why this business will win (1:15–2:15)

> Every company has policies, safety rules and SOPs that staff must know. Today, managers send a PDF and hope people read it. When an auditor or a customer asks for proof, they have none.
>
> Upskill Desk fixes that. A manager gives Claude any training material, a policy, a handbook, or even just a topic, and Claude writes a quiz with a short lesson. The manager adds staff one by one, from an Excel sheet, or just by asking Claude. Upskill Desk sends each staff member their own private link, grades them, issues a certificate, and shows the manager who's done, who's behind and who's overdue.
>
> It works like a real exam: staff only see their score and the right answers after the deadline, so nobody can pass answers around, but the manager sees every result the moment it's submitted. Staff can log in with their own password, and the app can email their link and a reminder 12 hours before the deadline.
>
> **Why not just Claude?** Claude can write a great quiz, but it can't send it to 50 people, collect their answers after the chat ends, grade them, chase the ones who are late, or hand an auditor a report. That's the part Upskill Desk does.
>
> And because Claude does all the writing on the customer's own plan, Upskill Desk has **no AI inside** and pays nothing for AI. That's why it can be cheap.

*Show: the dashboard with completion numbers, then the compliance report.*

## 4. Demo (2:15–4:00)

Prepare before recording: your manager account open in one tab, Claude in another, and a short policy text ready to paste (about 10 lines). Remove any old Upskill Desk connector in Claude first, so you can show the sign-in.

0. **Connect (0:15).** In Claude: **Settings → Connectors → Add custom connector**, URL `https://upskill-desk.onrender.com/mcp`, then **Connect**. The Upskill Desk window opens; sign in and click **Allow**. Say: *"Each company signs in with its own account, so Claude only ever touches their workspace."*

1. **Claude (0:30).** Paste the policy and type:
   *"Make a 6-question quiz from this policy with a short read-first summary, pass mark 80%. Add Priya Sharma, priya@example.com, Sales, and Rahul Mehta, rahul@example.com, Warehouse. Assign it to everyone due next Friday and publish it."*
   Say: *"Claude is reading the policy and writing the quiz. My app has no AI; it's receiving the result through MCP."*
2. **The app (0:20).** Refresh the dashboard. The quiz is there, live and assigned to 2 people.
3. **Edit (0:20).** Open the quiz, change one question's wording and the right answer, and click **Save**. Say: *"The manager is always in control."*
4. **Staff view (0:25).** On the People tab, click **Copy link** for Priya and open it in a private window. Read the summary, answer, and submit. She sees **"Submitted"**, but no score yet. Say: *"Like a real exam, staff see their answers after the deadline."* Then switch back to the manager tab and refresh People: Priya's score is already there.
5. **Access check (0:05).** Change one letter in the link: *"Ask your manager for access."* Only added staff can take it.
6. **Back to Claude (0:15).** Type: *"How is the team doing? Which question did people get wrong, and who hasn't started? Rewrite that question to be clearer."* Show Claude reading the results and fixing the question.

## 5. The money (4:00–4:45)

> **Cost to run:** today it runs on free plans: Render for the app and Neon for the database. When real customers arrive, I move to a paid app plan and a paid database plan, roughly $25–30 a month in total, shared across every customer. That's well under $1 per customer, and zero AI cost, because the customer's own Claude does all the AI work.
>
> **Price:** free for up to 10 staff, so a small team can try it with no risk. After that, $2 per staff member per month. A 50-person company pays $100 a month, less than one hour of a trainer's time. Almost all of that is margin.
>
> **First 100 customers:** three things. One, direct outreach to HR and operations managers at small companies that must prove training: logistics, clinics, restaurants and retail. Two, free ready-made quiz templates for common policies like leave, POSH and fire safety, which bring managers in. Three, listing Upskill Desk wherever Claude connectors are shared, because every Claude user is a possible customer.
>
> **After 1 year:** 100 paying companies, about 5,000 staff trained every month. **After 3 years:** the standard way small teams prove their staff are trained, connected to the HR tools they already use.

Say these as goals, not as facts.

---

## Before you hit record
- [x] App is deployed: https://upskill-desk.onrender.com
- [ ] UptimeRobot monitor is green, or open the app yourself 2 minutes before recording, so Claude doesn't wait for a cold start
- [x] The Claude connector uses the **Render** MCP link
- [x] The test account is empty (cleaned 14 Dec)
- [ ] Your own manager account is created with **Start free**, and that is the account you sign in with in Claude
- [ ] One rehearsal of the demo, start to finish

## What to submit
1. **Video link**, 5 minutes or less
2. **Live app:** https://upskill-desk.onrender.com, with test login `demo@upskilldesk.app` / `demo1234`
3. **MCP link:** `https://upskill-desk.onrender.com/mcp` (sign in with the test login when Claude asks), plus the 3 steps from the README's "Connect it to Claude" section. If a reviewer's Claude can't sign in, they can use the no-sign-in link: `https://upskill-desk.onrender.com/mcp/Am36zz0e5ri8czLn5za4gB8W48xtucY2`
