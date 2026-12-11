# Operations

Routines that keep the app's security controls working: alerts, access reviews, the audit archive, backups and restores, and data requests. The Health page in the admin panel (`/admin/health`) shows whether each one is set up.

## Security contact

Set `SECURITY_EMAIL` to the people who respond to security events, comma-separated, in `env.production` in your `wrangler.private.jsonc`. Set `SUPPORT_EMAIL` to a mailbox someone reads: people reply there to ask for account recovery or to report a change they didn't make.

| Alert                        | Sent when                                                   | What to do                                                                                     |
| ---------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Failed sign-ins              | 20 failed sign-ins within 15 minutes, across all accounts   | Filter the audit log by Sign-ins and Failed. Ban accounts or block IP addresses in Cloudflare. |
| New staff member             | Someone gets the viewer, support, or admin role             | Confirm it was planned. If not, set their role back to user and sign them out everywhere.      |
| Accounts deleted             | One person deletes 5 accounts within an hour                | Confirm it was planned. If not, remove their role, then restore from D1 Time Travel.           |
| Account recovery email       | A code was asked for on an account with email sign-in off   | Expect a reply to `SUPPORT_EMAIL`. If none comes, someone else may be trying to get in.        |
| Email sign-in turned back on | Staff turned email sign-in on for someone (recovery)        | Check it matches a recovery request that was verified.                                         |
| Access review due            | A review is overdue, or staff haven't signed in for 90 days | Do the access review below.                                                                    |

Alerts with the same cause are sent once an hour (once a week for access reviews). Each one is recorded in the audit log as `alert <kind>`, even when `SECURITY_EMAIL` isn't set.

`npm run user -- make-admin` changes the database directly, so it sends no alert and leaves no audit entry. Use it only for the first admin, then use the role menu in the panel. `npm run user -- reset-passkeys` is the same: only for the last admin when they're locked out, and otherwise use Reset passkeys in the panel.

## Access review

Every 90 days, an admin opens **Access review** in the panel and checks each person with staff access:

1. Does their work still need this role? Lower or remove it on their page if not.
2. Are they flagged as not seen in 90 days? Remove their access unless there's a reason to keep it.
3. Do they have a passkey? Staff need one to use the panel.

Then select **Mark review done**, with notes on what changed. The record keeps who had access at that moment. The daily job emails the security contact while a review is overdue.

## Tamper-proof audit archive

The daily job copies each finished day of the audit log to R2 as `audit-log/YYYY/MM/DD.ndjson`. A bucket lock stops anyone, admins included, from changing or deleting those files, even with Cloudflare account access to the Worker. Each file's metadata has the SHA-256 of its contents and of the day before, so a missing or edited day stands out.

Set it up once:

```sh
npx wrangler r2 bucket create hono-startup-audit
# Keep every file for 7 years. Locks can't shorten retention for files already written.
npx wrangler r2 bucket lock add hono-startup-audit --name keep-audit-log --prefix audit-log/ --retention-days 2557
```

Then add the binding to `env.production` in `wrangler.private.jsonc`, and deploy:

```jsonc
"r2_buckets": [{ "binding": "AUDIT_ARCHIVE", "bucket_name": "hono-startup-audit" }],
```

Choose the retention to match your obligations; 7 years is a common choice for financial records. Give as few people as possible Cloudflare permissions that can remove bucket lock rules. The job archives the last 7 finished days that aren't archived yet, so it fills in after a failed run. To read a day, download it from the bucket in the dashboard, or run `npx wrangler r2 object get hono-startup-audit/audit-log/2026/12/09.ndjson --remote`.

## Backups and restores

D1 Time Travel is always on. It can restore the database to any minute in the last 30 days (7 days on the Workers Free plan). There's nothing to set up.

### Restore the database

A restore overwrites the whole database in place and cancels queries in flight, so changes made after the restore point are lost. Write them down first if you need to redo any.

1. Find the time to go back to, such as just before a bad migration or a mistaken bulk delete. The audit log shows when each change happened.
2. Note the current bookmark, so you can undo the restore:
   ```sh
   npx wrangler d1 time-travel info DB --env production
   ```
3. Restore to the chosen time (Unix seconds or RFC 3339):
   ```sh
   npx wrangler d1 time-travel restore DB --env production --timestamp=2026-12-10T14:30:00Z
   ```
4. Check the app: open the admin panel, look at the Health page, and check the data you restored.
5. To undo, restore to the bookmark from step 2: `npx wrangler d1 time-travel restore DB --env production --bookmark=...`.

With your settings in `wrangler.private.jsonc`, add `-c wrangler.private.jsonc` to each command.

### Restore drill

Test restores twice a year, so you know they work before you need one. D1 can't restore into a copy, so test on a non-production database:

1. Create a scratch database and apply migrations: `npx wrangler d1 create restore-drill`, then add it to a scratch wrangler file and run `npx wrangler d1 migrations apply DB --remote -c that-file`.
2. Add a few rows with `npx wrangler d1 execute`, note the time, wait two minutes, then delete them.
3. Restore to the noted time and check the rows are back.
4. Record the date, who ran it, and the result, then delete the scratch database.

### Longer backups

Time Travel keeps 30 days. For longer history, the audit archive keeps the audit log, and you can export the whole database with `npx wrangler d1 export DB --remote --env production --output backup.sql` and store the file somewhere encrypted. Exports contain personal information, so treat them like the database itself.

## Data requests

When someone asks for a copy of their data, a support or admin staff member opens their page in the panel and selects **Download their data**. People can also download their own with `GET /api/account/export`, or from the account page. Each staff download is recorded in the audit log.

When someone asks to delete their data, they can do it themselves from their account, or an admin deletes the account in the panel. Deleted data stays in Time Travel history for up to 30 days, and audit log entries about the account are kept for `AUDIT_LOG_DAYS`.
