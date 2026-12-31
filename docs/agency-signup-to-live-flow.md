# From agency sign-up to a working tenant

How a new travel agency goes from signing up to running day to day in Travana, as the code works today (30 Dec 2026).

The flow has seven stages:

1. Sign up
2. Verify the email
3. Onboarding wizard
4. Set the agency up (profile, team, operators, integrations, messages, targets)
5. Staff accept their invites
6. Super Admin tasks
7. Background jobs (environment flags)

"Owner" in this document means the person who signed up. Their role is `org_admin`.

---

## Stage 1: Sign up

| | |
|---|---|
| Who | Anyone. No login needed. |
| Page | `/signup` or `/signup-agency` |
| Fields | Business name, first name, last name, email, password (at least 8 characters) |
| Endpoint | `POST /api/v2/onboarding/signup` (5 tries per 15 minutes; an email already in use gets a 409) |

One database transaction creates the following.

**The agency (organization)**
- A slug made from the business name, with a suffix if it is taken.
- Plan **starter**, active.
- A seat limit copied from the starter plan.
- Main colour `#2563eb`. This is the sign-up default; the profile page and Customer Hub treat it as "not set".
- A trial end date of today + 14 days. This is stored only and nothing enforces it (see [Gaps](#gaps-to-be-aware-of)).
- `settings.onboarding.status = "pending"`.

**One placeholder shop**
- Named after the business and marked as the default shop.
- Standard opening hours.

**The owner's user**
- Role `org_admin`, email **not verified**.
- A verification link that lasts 24 hours.
- The owner's shop membership and an empty HR record.

**Tour operators**
- The agency is linked to the standard catalogue of about 150 operators, each at its standard commission.

**Not created yet**
- **No billing account.** One is made later and defaults to **manual** billing, which Travana manages.
- **No SMS credit row.** The text allowance comes from the agency's own figure, then the plan's, then a default of 100 a month.

Code: `server/v2/modules/onboarding/onboarding.service.ts`, `onboarding.repository.ts`; client `client/src/features/onboarding/components/signup-form.tsx`.

---

## Stage 2: Verify the email

1. The owner gets an email with a `/verify-email?token=…` link.
2. Opening it marks the email verified. They can ask for a new link once every 60 seconds.
3. **Until then they cannot log in.** Login returns 403 `EMAIL_NOT_VERIFIED`.
4. Verification also creates the agency's **SendSeven workspace** in the background. SendSeven is the messaging provider for WhatsApp, Facebook and the other channels. This step needs `SENDSEVEN_PLATFORM_TOKEN` on the server; without it the step is skipped. The attempt is made once here; if it fails, a manager presses **Set up messaging** on the Integrations page (4.4). An agency created by a Super Admin through the API gets the same attempt.

---

## Stage 3: Onboarding wizard (`/onboarding`)

| | |
|---|---|
| Who | Owner only |
| When | On first login. Any page outside sign-in, the portal and public quote pages redirects the owner to `/onboarding` until the wizard is finished. |

### Step 1: Business (required)
- Single shop or several shops.
- Business name, phone, address, website and email.
- These are saved to the agency profile. For a single-shop agency they are also copied onto the placeholder shop.

### Step 2a: Agents (single-shop agencies; can be skipped)
- Type people in, or upload a CSV or spreadsheet, then review the list.
- Each person is invited to the shop as an **agent** or **branch manager**.
- Every invite needs a free seat.
- **Owner and managers who sell** (so they can be set a target):
  - The locked owner row has **I also sell** (off by default, saved at once). It adds the Agent role; the owner stays Owner. In a multi-shop agency their targets sit under the first shop created.
  - A **Branch Manager** row has **Also sells** (off by default). The invited manager gets the Agent role on top, and shows on Targets straight away with a Pending pill. Seats are unchanged.
  - The spreadsheet has no column for it: tick on the review screen after uploading.

### Step 2b: Shops (multi-shop agencies; can be skipped)
- Between 1 and 50 shops, each with name, phone, address and email. A manager email is optional.
- The first shop takes over the placeholder shop.
- Every other shop counts against the plan's **shop limit**.
- A manager email sends a branch manager invite. **Also sells** beside it (only once an email is typed) gives that manager the Agent role too.

### Step 3: Team (multi-shop agencies; can be skipped)
- Each person goes to a shop or is set as a **homeworker**.
- The homeworker commission (0–100%) is saved here.

### Step 4: Done
- Shows the setup checklist (below).
- **Go to dashboard** marks onboarding **complete** and opens `/agency/overview`.

### Setup checklist

It appears on the Done step and on the admin dashboard until it is dismissed.

| Item | Done when | Opens |
|---|---|---|
| Account | Always | — |
| Business details | Profile phone and address are filled | `/agency/profile` |
| Invite your team | Any other user exists | `/agency/team` |
| Set targets | A target exists for this month | `/agency/targets` |
| First enquiry | Any enquiry exists | `/pipeline` |

Code: `server/v2/modules/onboarding/onboarding-setup.service.ts`; client `client/src/features/onboarding/**` and the gate in `client/src/App.tsx`.

---

## Stage 4: Set the agency up

None of these steps is enforced by the app. Together they make the agency fully working.

### 4.1 Business profile and branding: `/agency/profile`
- **Who:** the owner.
- **Tabs:**
  - Logos and colours
  - Business details
  - Contact and social
  - Shops and hours
  - Legal and wording
- **Shown to customers:**
  - the logo, colours and fonts theme the Customer Hub and the public quote page
  - the legal details, social links and WhatsApp number appear in the Hub footer and on quotes
- **Completeness:** a score covers 12 items:
  - logo and icon
  - company number and VAT
  - ABTA and ATOL
  - WhatsApp and emergency numbers
  - social links
  - terms, privacy and about

  Missing items show an amber dot on their tab.

### 4.2 Teams and roles: `/agency/team`
- **Who invites:**
  - the owner invites anyone
  - a branch manager can only invite agents to their own shop
- **Roles:**
  - branch manager
  - agent
  - homeworker (the owner only can invite)
  - referral agent (needs no seat)
  - social media manager
- **Seats:** active members plus pending invites, checked against the plan's seat limit.
- **Also sells (Agent):** the owner can switch it for an Owner or Branch Manager, including a manager who has not accepted their invite yet. Their main role stays.

### 4.3 Tour operators: `/agency/tour-operators`
- Already filled with the standard catalogue at sign-up.
- The owner or branch managers set the agency's own commission % for each operator and add missing operators. This affects profit on every quote.

### 4.4 Integrations: `/agency/integrations`
- **Who:** managers.
- **SendSeven workspace:**
  - it should already exist from Stage 2
  - if it doesn't, managers get a **Set up messaging** button that creates it (`POST /api/v2/channels/workspace`); the page shows why if it can't
- **Connecting channels:**
  - WhatsApp, Facebook and the other channels
  - managers connect them
- **WhatsApp templates:**
  - needed to message a customer after the 24-hour WhatsApp window has closed
- **iSell:**
  - the owner saves the agency's iSell login
  - the **Super Admin** turns checking on

### 4.5 Messages and automatic messages: `/agency/messages`
- **Who:** managers.
- **What:** turn on the automatic customer messages they want.
- **Default:** the new automatic messages are off.

### 4.6 Targets and break-even: `/agency/targets`
- **Who sets what:**
  - shop and business targets: the owner
  - agent targets: the owner or a branch manager
- **Break-even:** the owner enters each shop's break-even per month here. It feeds the Forwards page.

### 4.7 Fixed things the agency doesn't set up
- **Lead sources:** a fixed list in the code.
- **Customer portal:** works for any agency. Customers sign in with a PIN or a magic link.

---

## Stage 5: Staff accept their invites

1. Each invitee gets an email with an `/accept-invite?token=…` link, valid for 7 days.
2. They enter their name, phone and password. That verifies and activates them.
3. From then on they can create enquiries, quotes and bookings. Nothing else in the code blocks a newly invited agent.

---

## Stage 6: Super Admin tasks

| Task | Needed when |
|---|---|
| **Upgrade the plan** (starter → growth or enterprise) | Before a multi-shop agency can add a 2nd shop. Starter allows 1 shop and 10 seats. |
| **Switch billing to Stripe** | When the agency should pay by card. New agencies are on manual billing, and checkout is refused until this is switched. |
| Set allowance overrides (texts, WhatsApp) | Only for agencies that need more or less than their plan gives. |
| iSell mode, test login, pause | When the agency uses iSell checking. |
| Bot settings, social accounts, impersonation | As needed. |

The plans must be seeded once per environment with `scripts/seed-plans.ts`:

| Plan | Shops | Seats | Price |
|---|---|---|---|
| Starter | 1 | 10 | £49/month |
| Growth | 4 | 50 | £99/month |
| Enterprise | unlimited | unlimited | £499/month |

Pages: `/platform-admin/organizations/:id`, `/platform-admin/plans`.

**Billing lock.** Only Stripe-billed agencies that are unpaid, paused or cancelled get locked. Their staff get 403 `BILLING_LOCKED`. The owner can still open the Billing page. Manual agencies are never locked.

---

## Stage 7: Background jobs (environment flags)

These run on the server for every agency. Each one is on only when its flag is set.

| Job | When (UK time) | Flag |
|---|---|---|
| Departure reminder texts | 09:00 | `SMS_DEPARTURE_SWEEP_ENABLED=true` |
| Scheduled automatic messages | 09:00 | Production only; each agency's switches decide what is sent |
| Quiet-hours message release | 08:00 | Always on |
| iSell booking checks | 07:00 | `ISELL_CHECK_CRON_ENABLED` |
| iSell reader | Every 2 minutes | `ISELL_READER_ENABLED` |
| Old Grok wake sweep | — | `ISELL_PLATFORM_WAKE_ENABLED` (**on by default in production**; set it to `false`) |
| Stripe reconcile | 02:15 | `BILLING_RECONCILE_CRON_ENABLED` |
| Usage alert emails | Hourly | `USAGE_ALERTS_CRON_ENABLED` |
| Log and import clean-up | Nightly | Always on |

**Needed for sign-up to work at all:**
- a real email provider
- `BASE_URL` or `PUBLIC_BASE_URL`, so verification and invite links point to the right site
- `SENDSEVEN_PLATFORM_TOKEN`, so the messaging workspace is created

---

## The flow at a glance

```
Sign up ──► Verify email ──► Log in ──► Onboarding wizard
              │ (creates SendSeven        │ Business → Agents/Shops → Team → Done
              │  workspace)               ▼
              ▼                    Admin dashboard + setup checklist
                                          │
        ┌───────────────┬────────────────┼───────────────┬───────────────┐
        ▼               ▼                ▼               ▼               ▼
  Business profile  Teams & Roles   Tour operators   Integrations    Messages / Targets
  (branding, legal) (invites, seats) (commission %)  (WhatsApp etc.) (auto messages, break-even)
                          │
                          ▼
                 Staff accept invites ──► Enquiries, quotes, bookings

  Super Admin, alongside: upgrade plan for 2+ shops · switch to Stripe billing · iSell · overrides
```

---

## Gaps to be aware of

1. **The 14-day trial is not enforced.** The end date is stored, but nothing acts on it: no warning, no lock.
2. **The starter plan blocks the multi-shop wizard.** Starter allows 1 shop, so a multi-shop agency's 2nd shop onward fails with "branch limit reached" until a Super Admin upgrades the plan.
3. **The onboarding redirect runs in the browser only, and lets the owner through if the status check fails.** The **Continue anyway** fallback lasts one browser session only.
4. **Dismissing the setup checklist is remembered per browser,** not per agency.
5. **Card billing needs a manual step.** New agencies can't pay by card until a Super Admin switches them to Stripe.
6. **Not confirmed:** whether production's plan rows match the seed script.
