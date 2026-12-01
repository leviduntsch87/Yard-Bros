# Yard Bros CRM

Team CRM for Yard Bros Landscaping: customer pipeline, crew schedule, invoices, and team accounts with admin and employee roles.

## Features

- **Team accounts.** Everyone signs in with their own email and password. **Admins** can add people, make someone an admin or remove admin access, reset passwords, deactivate accounts, edit company settings, and delete customers or invoices. **Employees** can add and update customers, jobs and invoices.
- **Customer pipeline.** A drag-and-drop board with these stages: New Lead → Contacted → Estimate Sent → Scheduled → In Progress → Completed / Lost. Each customer record holds name, phone, email, address, gate code, project type, project details, lot size, estimated value, lead source and assigned employee. It also has a running notes and activity log.
- **Schedule.** A week view of every job. From any customer you can click **Schedule job** to put them on the calendar, and that moves them to *Scheduled* in the pipeline. Each job shows the customer's phone, address, gate code and project details, plus buttons to call, text or get directions. You can filter to **My jobs**.
- **Invoices.** Build invoices with line items, quick-add service presets and sales tax, then send them by email or text. The customer gets a private link to view, print or save the invoice as a PDF. You can track Draft, Sent, Overdue, Paid and Void invoices, and you can create an invoice straight from a completed job.
- **Dashboard.** Shows today's jobs, upcoming work, the pipeline funnel, unpaid and overdue totals, and revenue for the month.
- Works on phones, for crews out in the field.

## Run it

Requires **Node.js 22.13 or newer**. The database uses Node's built-in SQLite, so you don't need a database server.

```bash
npm install
npm start
```

Open http://localhost:3000. The first time you open it, you'll be asked to create the **owner admin account**. After that, go to **Team** to add your employees.

The data is saved in `data/yardbros.db`. Back up that file.

## Logo

The app shows `public/logo.png` if that file exists, and falls back to `public/logo.svg` if it doesn't. To use your official logo file, save it as `public/logo.png`.

## Sending invoices by email (optional)

If email isn't set up, **Send** opens your own email app with the message and invoice link already filled in. You can also text the link. To send emails directly from the CRM, set these environment variables:

| Variable | Example |
| --- | --- |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` (or `465`) |
| `SMTP_USER` | `office@yardbros.com` |
| `SMTP_PASS` | an app password from your email provider |
| `SMTP_FROM` | `Yard Bros <office@yardbros.com>` |
| `APP_URL` | `https://crm.yardbros.com` (used for invoice links) |

## Putting it online for the team

Deploy it to any host that runs Node and has a **persistent disk** for the `data/` folder, such as Render, Railway, Fly.io or a small VPS. Set:

- `PORT`: the port your host gives you
- `DATA_DIR`: a path on the persistent disk
- `COOKIE_SECURE=true` when the site is served over HTTPS (it should be)
- `APP_URL`: your public address, so invoice links point to the right place

## Web demo

`python3 demo/build.py docs/index.html --standalone` builds a single-file demo of the app. It needs no server: `demo/backend.js` answers the app's requests from sample data kept in the viewer's browser. The demo is for showing the app to people, not for running the business.

The built demo is in `docs/` and is served by GitHub Pages at https://leviduntsch87.github.io/Yard-Bros/ (Settings → Pages → Deploy from a branch → `/docs`). Rebuild it after changing the app.
