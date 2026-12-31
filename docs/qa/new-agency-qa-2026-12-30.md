# QA report: a new agency from sign-up to day-to-day work

**Date:** 30 Dec 2026
**Build:** the local `dev` checkout, with today's uncommitted changes
**Where:** the test server and its own test database (`travana_test_pg`). Email, SMS, WhatsApp, Stripe, file storage and iSell are blocked or faked.
**How:** one continuous story through the real screens. A brand-new agency is created on the sign-up page, then used by the owner, an agent, a branch manager, a homeworker and a customer. The journey is kept as a browser test in `e2e/qa/new-agency-journey.spec.ts`.

## Summary

| | |
|---|---|
| Steps run | 17 test steps, all green. 7 checks are marked as known bugs. |
| Real bugs found | 8 (**2 major**, 3 minor, 3 cosmetic) |
| Needs a human look | 6 (1 possibly major) |
| Console or page errors | None |
| Slow actions (over 3 s) | 1 (first load of the public quote, about 3.1 s) |

The main journey works from start to finish:

1. sign-up and verification
2. the onboarding wizard
3. setup
4. invites
5. client, enquiry, quote and commission
6. the customer accepts
7. booking and passengers
8. payment and dashboards

Access rules held everywhere they were tested.

The two major problems are:

1. **New agencies see made-up inbox conversations.**
2. **A customer can get stuck on their first Customer Hub sign-in.**

---

## Bugs

### 1. Major: a new agency's inbox shows 6 made-up conversations

> **Fixed 30 Dec 2026.**
> - The sample data has been removed completely.
> - An agency with no SendSeven link now gets an empty inbox with zero counts and no badge.
> - Actions such as send and assign give a clear "not configured" error.
> - The journey test proves it.

- **Steps:** a brand-new agency with no messaging workspace opens the Inbox.
- **Expected:** an empty inbox and the "No channels connected yet" notice.
- **Actual:**
  - The notice shows.
  - Under it are 6 sample conversations (Sarah Johnson, Michael Brown, Emma Davis…), each marked "Overdue 713d".
  - A red **6** badge appears on the Inbox menu item for the owner, the agent and the manager.
- **Cause:** `server/v2/utils/sendseven.ts` serves sample data whenever an agency has no SendSeven link, unless `CONVERSATIONS_DISABLE_FIXTURES=true` is set. The sample store is shared by every agency on the server.
- **Real-world impact:**
  - Agencies with a SendSeven account (like Alcoves Travel) are not affected.
  - Any agency created while the platform SendSeven token is missing, or whose account creation failed, would see fake customers.
- **Screenshot:** `25-inbox-no-channels.png`

### 2. Major: a customer can't get past "What are you into?" on first sign-in

> **Fixed 30 Dec 2026.**
> - When there are no interests to choose from, the step is skipped.
> - If the page is opened directly, Continue works.
> - The journey test now passes on a database with no interests.

- **Steps:** a customer signs in to the Customer Hub for the first time and chooses a PIN.
- **Expected:** they reach their quotes.
- **Actual:**
  - They are sent to "What are you into?", which says "There are no interests to choose from yet".
  - The **Continue** button stays disabled, so they cannot get any further.
- **Cause:**
  - The interests are platform data, and nothing in the agency screens creates them.
  - With none in the database, Continue needs at least one pick that can't be made (`InterestsView.tsx`).
- **Affects:** any environment with no interests set up.
- **Screenshot:** `44a-portal-interests.png`

### 3. Minor: the Share quote button says "Sent" when nothing was sent
- **Steps:** press Send on the Share quote pop-up while WhatsApp isn't connected.
- **Actual:**
  - The button turns into "Sent" with a tick.
  - The box below says WhatsApp isn't connected, to send it from your phone instead.
- **Cause:** the label comes from "link copied" (`QuoteShareDialog.tsx`).
- **Screenshot:** `39-share-sent.png`

### 4. Minor: the Daily Brief says a quote was sent, but the counters say 0
- **Steps:** follows on from bug 3. "Open in WhatsApp" was never pressed.
- **Actual:**
  - "Happening now" says "Aaron sent a quote to a customer".
  - "Quotes sent" is 0, and team activity shows 0 sent and 0% conversion.
  - The quote page says "Sent: Not recorded".
- **Cause:** the activity line is logged even when the quote only fell back to the phone.
- **Screenshot:** `56-daily-brief.png`

### 5. Minor: "To be confirmed to to be confirmed" on quotes with no flights
- **Steps:** open a quote that has no flight details, on the public page and in the Customer Hub.
- **Actual:**
  - Both flight rows read "To be confirmed to to be confirmed".
  - The hotel row is titled just "Accommodation".
- **Cause:** `portal/lib/quote-journey.ts`.
- **Screenshots:** `41-public-quote.png`, `45-portal-accepted.png`

### 6. Cosmetic: the homeworker invite error uses a different field name
- **Steps:** invite a homeworker and leave the share box empty.
- **Actual:** the field is labelled "Commission share they keep, %", but the error says "Profit share is required".
- **Screenshot:** `15-team-invite-homeworker.png`

### 7. Cosmetic: passenger titles are inconsistent
- **Actual:** the list shows "Mr." with a full stop beside "Mrs", "Ms" and "Miss".
- **Screenshot:** `49-passengers.png`

### 8. Cosmetic: client page tabs run together
- **Actual:** at 1440 px, "Portal access" and "Referral network" have no gap between them.
- **Screenshot:** `50-client-bookings.png`

---

## Needs a human look

### 9. Possibly major: Balances and the Daily Brief were very slow on a long-used test database
- **Timings:**

  | Page | Time with one booking |
  |---|---|
  | Balances list | 14.5 s |
  | Balances summary | 50 s |
  | Daily Brief | 10.8 s |

- **Display:** after the payment, the list still showed £2,600 and "£0 collected" until it caught up.
- **What made it slow:**
  - The summary query took 50 s with the Postgres JIT setting on, and 31 ms with it off.
  - On a freshly created database the same pages took 50–105 ms.
- **What to check:** run `SHOW jit;` on the live database and time these pages there.

### 10. Minor: the Targets editor opens on next year
- **Steps:** follow the checklist's "Set targets" and enter December.
- **Actual:**
  - The editor opens on 2027 while the year button shows 2026.
  - The year buttons don't move the editor; only a row's Edit does.
  - Saving under 2027 leaves the checklist unticked.
- **Related:** this is the same confusion as the Alcoves Travel targets earlier today.
- **Screenshot:** `21-targets-before.png`

### 11. Minor: a branch manager's Targets page shows "£325 of £0"
- **Steps:** a branch manager opens Targets while no targets are set for their agents.
- **Actual:** it shows "£325 of £0", and every person reads "On track" and "Allocated". Expected: "No target".
- **Screenshot:** `65-manager-targets.png`

### 12. Minor: the homeworker dashboard says "100% to target" with no bookings
- **Actual:** it means 100% still to go, but reads as if the target has been met.
- **Screenshot:** `66-homeworker-home.png`

### 13. Minor: turning on "Also sells" for the owner changes nothing visible
- **Actual:**
  - Owners start on the agent menu, so the agent pages are already there before the switch.
  - The admin pages are only in the other menu mode.
- **Screenshot:** `17-team-also-sells.png`

### 14. Minor: "Connect a channel" leads to a dead end without a messaging account
- **Steps:** with no SendSeven account, press Connect a channel on the inbox notice.
- **Actual:** Integrations only says the account "isn't set up yet… contact support".
- **Why it happened here:** this is expected on the test server, which has no SendSeven platform token.
- **What to check:** what a real new sign-up sees.
- **Screenshot:** `24-integrations.png`

---

## What worked

| Step | Result |
|---|---|
| **Sign up and verify** | Short password and taken email are explained clearly. Sign-in before verifying is blocked with a clear message. The emailed link works. The first sign-in goes to the wizard. |
| **Onboarding wizard** | Name and email are prefilled. An empty row is ignored. "1 invite sent" is shown. The checklist shows 3 of 5. |
| **Owner setup** | The profile saves and survives a reload (83% complete; only the images are missing). The manager and homeworker invites take seats from 2 to 4 of 10. 147 tour operators are linked and a commission saves. A target for this year ticks the checklist. Messages, Billing and Monthly usage load without errors. |
| **Agent** | The invite is accepted. The client, enquiry and quote save. 12.5% commission gives £325 profit on £2,600. The pipeline card is correct. |
| **Customer** | The public quote shows no cost or commission. The default PIN must be changed. "I'm interested" is recorded. |
| **Booking** | The agent sees the acceptance. The HAYS reference is tidied to HAY-2468135. The passenger saves. The client page and the Booked column are correct. |
| **Money** | A £600 payment on £2,600 leaves £2,000 in the drawer, the list and the totals. The dashboard shows £325 profit, 6% of a £5,000 target. |
| **Extras and access** | Ticket, task and Lost enquiry work. The branch manager gets "access denied" on every owner-only page tried and can open the manager pages. The homeworker cannot see the agent's deals, ticket or client. |

## Not tested

- **Real outside services:** email, SMS, WhatsApp, Stripe payments, file storage and iSell (all blocked on the test server). So there was no channel connection, template or message actually delivered.
- **Uploads:** logo and icon (the test server has no storage).
- **Other agency set-ups:**
  - a multi-shop agency
  - spreadsheet invites (both covered by the existing wizard tests)
  - the referral agent and social media manager roles
- **Background and platform work:**
  - automatic messages actually going out
  - scheduled jobs
  - Super Admin tasks
- **Devices and later steps:**
  - phone-sized screens and other browsers
  - the Customer Hub after booking (bookings, documents, messages)
- **Live settings:** whether the live server sets `CONVERSATIONS_DISABLE_FIXTURES` or has JIT on.

## Files

- **Journey test:** `e2e/qa/new-agency-journey.spec.ts` (with `e2e/qa/qa-recorder.ts`). Rerun with `npx playwright test e2e/qa/new-agency-journey.spec.ts`. The checks for bugs 1–6 are marked as known failures; remove each mark once its bug is fixed.
- **Screenshots and raw notes:** `e2e-results/qa/`. These are overwritten on each run.
