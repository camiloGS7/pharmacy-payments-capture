# Pharmacy Payments Capture

Real-time capture of QR bank-transfer payments (Bre-B / Nequi) for a small pharmacy, from the bank's notification emails to a live dashboard at the counter.

> **In production** at a neighborhood pharmacy in Bogotá, Colombia, where it records every QR payment the store receives.

![Summary dashboard](docs/screenshots/summary.png)

## The problem

In Colombia, most small purchases are now paid by scanning a QR code with a banking app (Bre-B, the national instant-payments network, through Nequi, Bancolombia, Daviplata, Nu and others). The pharmacy's only record of each payment is a notification email from Nequi. That caused three daily problems:

- **"Did the payment arrive?"** Before handing over the medicine, staff had to unlock a phone and scroll through emails while the customer waited.
- **No end-of-day picture.** Closing the till meant adding up dozens of emails by hand, then reconciling them with card terminal totals and counted cash.
- **Lost payments.** A payment whose email was opened (or missed) on the phone was easy to forget, and nothing flagged it.

This project turns the inbox into a database and gives the counter one screen that answers all three questions.

## Architecture

```mermaid
flowchart LR
    A["Customer pays by QR<br/>(Bre-B / Nequi)"] --> B["Nequi notification email"]
    B --> C["Gmail inbox"]
    C -- "IMAP IDLE (push)" --> D["Python listener<br/>escuchar_pagos.py"]
    D -- "parse HTML, INSERT<br/>UNIQUE(transaction no.)" --> E[("Postgres<br/>Neon")]
    E --> F["Node.js / Express API"]
    F --> G["React dashboard<br/>(desktop + mobile)"]

    subgraph Railway
        D
        F
        G
    end

    H["Nightly reconciliation<br/>reconciliar.py"] -. "backfill missed emails" .-> E
```

| Component | What it does | Tech |
| --- | --- | --- |
| **Capture listener** (`escuchar_pagos.py`) | Keeps an IMAP IDLE connection open to Gmail, so a payment is stored a few seconds after the email lands. Parses the Nequi HTML and inserts into Postgres. | Python 3.11, IMAPClient, BeautifulSoup, psycopg2 |
| **Polling + reconciliation** (`procesar_pagos.py`, `reconciliar.py`) | Same parser, run on a schedule as a safety net. Reconciliation re-scans the last *N* days (read-only) and fills any gaps. | Python, optional GitHub Actions cron |
| **Database** | One `transacciones` table plus tables for cash closings, expenses, store credit and an out-of-stock list. | Postgres on Neon (serverless, branchable) |
| **API + dashboard** (`dashboard-web/`) | A single Node process serves the REST API and the built React app on the same origin. The dashboard refreshes every minute and plays a sound on new payments. | Node.js, Express, `pg`, PDFKit · React 18, Vite, TanStack Query |
| **Hosting** | Two Railway services: the always-on Python listener and the web app. | Railway |

### Design decisions worth calling out

- **Idempotent by design.** Duplicates are prevented by a `UNIQUE` constraint on the bank's transaction number, never by Gmail's read flag. An early version used `UNSEEN` and lost 18 payments in a single day, because staff opened the notifications on their phones before the script ran. Now the listener, the cron job and the reconciliation can all run at once without double-counting.
- **Three layers of capture.** Push (IMAP IDLE, within seconds), periodic polling (minutes), and nightly reconciliation (days). If one layer is down, the next one catches up.
- **A connection that doesn't go quiet.** Gmail drops long IDLE sessions without warning, so the listener re-opens IDLE every 10 minutes and does a full inbox check each time. It uses a 60-second socket timeout and exponential backoff on reconnect (30 s up to 5 min).
- **Fail loudly on unknown emails.** Known non-sale notifications (e.g. outgoing transfers) are skipped by subject, one by one. Any other email that doesn't parse makes the run exit with an error, so a change in Nequi's email template shows up right away instead of silently dropping sales.
- **Timezone-safe.** Timestamps are stored as Bogotá local time, and `DATE`/`TIMESTAMP` values are passed to the frontend as strings, so no layer shifts a payment into the wrong day.
- **Safe concurrent edits.** Daily cash closings use optimistic concurrency (a `version` column, HTTP 409 on conflict) and keep a JSONB before/after audit history.
- **Small, boring infrastructure.** One web process, same-origin API (so no CORS), a 64-line migration runner instead of an ORM, pinned Python dependencies, and a Neon test branch for trying migrations before they touch real data.

## Features

- **Summary:** today's total vs. the same time yesterday, progress toward a daily sales goal, average and largest payment, and an instant "did the payment arrive?" search by name, amount or reference.
- **Payments:** searchable list filtered by period and bank, with a detail view and CSV export.
- **Reports:** end-of-day cash closing (QR payments, card and cash, minus expenses), sales totals by payment method, and PDF export.
- **Store credit:** customers' balances, purchases on credit and repayments, with a pre-filled WhatsApp reminder.
- **Out-of-stock list:** items to reorder, tracked from pending to ordered to received, exportable as PDF.
- Light and dark themes, a responsive mobile layout with bottom navigation, and alerts for new payments.

| Payments | Sales report |
| --- | --- |
| ![Payments](docs/screenshots/payments.png) | ![Sales report](docs/screenshots/sales.png) |

*Screenshots use generated demo data (no real customers), and all amounts are blurred.*

## Running it locally

**Requirements:** Python 3.11+, Node.js 20+, a Postgres database (a free [Neon](https://neon.tech) project works; a local Postgres also works with `?sslmode=disable`), and a Gmail account with an [app password](https://myaccount.google.com/apppasswords).

```bash
# 1. Configuration (one .env at the repo root feeds both Python and Node)
cp .env.example .env          # then fill in GMAIL_ACCOUNT, GMAIL_APP_PASSWORD, NEON_CONEXION_STR

# 2. Database schema
cd dashboard-web
npm install
npm run migrar                # applies dashboard-web/migraciones/*.sql (idempotent)

# 3. Dashboard (API + React build on http://localhost:3001)
npm run build
npm start

# 4. Payment capture (in another terminal, from the repo root)
pip install -r requirements.txt
python escuchar_pagos.py      # long-running IMAP IDLE listener (Ctrl-C to stop)
```

Other entry points:

```bash
python procesar_pagos.py      # one-off check of the last 2 days
python reconciliar.py 7       # backfill anything missing from the last 7 days (read-only on Gmail)
python obtener_correo_nequi.py  # dump the latest Nequi email HTML to debug the parser

cd dashboard-web
npm run dev                   # API with auto-reload
npm --prefix frontend run dev # Vite dev server on :5173, proxies /api to :3001
npm test                      # unit tests (node:test)
```

### Deploying on Railway

1. **Listener service:** repo root, start command `python escuchar_pagos.py`.
2. **Dashboard service:** root directory `dashboard-web`. Railway runs `npm run build` and then `npm start`.
3. Set `GMAIL_ACCOUNT`, `GMAIL_APP_PASSWORD` and `NEON_CONEXION_STR` as variables on both services.

The GitHub Actions workflows in `.github/workflows/` are an optional extra safety net. They only run on a schedule if you set the repository variable `ENABLE_SCHEDULED_JOBS=true` and add the same three values as repository secrets.

## Project layout

```
escuchar_pagos.py        IMAP IDLE listener (production capture)
procesar_pagos.py        Email parser + DB insert; also runnable as a one-off poll
reconciliar.py           Backfill over a configurable window
obtener_correo_nequi.py  Diagnostic: save the raw email HTML
dashboard-web/
  server.js              Express app: /api routes + static React build
  rutas/                 API routes (summary, payments, sales, closings, credit, out-of-stock)
  lib/                   DB pool, PDF generation, validation, date helpers
  migraciones/           SQL migrations
  test/                  Unit tests
  frontend/              React + Vite app
```

## A note on language

The users are Spanish-speaking pharmacy staff, so the UI, code identifiers and comments are in Spanish (`pagos` = payments, `fiados` = store credit, `faltantes` = out-of-stock items, `cierre` = cash closing). This README is the English entry point.
