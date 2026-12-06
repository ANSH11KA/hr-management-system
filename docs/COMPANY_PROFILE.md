# Company Profile: setup and operations

Company Profile (Organization Setup → Company Profile, `/organization/company`) is described in [COMPANY_PROFILE_SPEC.md](COMPANY_PROFILE_SPEC.md). This page covers what you need to set up and run it.

## Environment variables (`server/.env.development.local`; production: `.env.production.local`, see CLAUDE.md)

| Variable | Required | What it does |
| --- | --- | --- |
| `COMPANY_DATA_KEY` | No | Base64 32-byte key that encrypts bank account numbers and signatory PANs at rest. If it is not set, `EMPLOYEE_DATA_KEY` is used. |
| `IFSC_LOOKUP_URL` | No | Base URL for the IFSC → bank/branch lookup (`GET <url>/<IFSC>`). Default `https://ifsc.razorpay.com`. Set it to `off` to turn the lookup off; users then type the bank and branch themselves. Only the IFSC code is sent. |
| `DATA_GOV_IN_API_KEY` | No | Only for `npm run build:pincodes`, to refresh the PIN directory (see below). The server doesn't read it. |

Generate a key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

**Choose the key once.** Values encrypted with one key can't be read with another. If you change `COMPANY_DATA_KEY` (or `EMPLOYEE_DATA_KEY` while it is the fallback) after data is stored, the masked last four digits still show, but every bank account and signatory PAN has to be entered again. Use the same key on every server that shares the database.

## Permissions

| Permission | Lets the user | Given to HR by default |
| --- | --- | --- |
| `organization.company.manage` | Open and edit every Company Profile section, submit bank account changes, upload and review documents, receive expiry reminders | Yes |
| `organization.company.approve` | Approve or reject bank account changes and mark accounts verified or failed | No |

Every Company Profile route also needs the HR role.

Setup:

1. Run `npm run init:permissions` in `server/` against each database (dev: `npm run init:permissions`; production: `npm run prod -- src/scripts/initializePermissions.js`). It adds or updates both permissions and gives HR `organization.company.manage`. Without it, HR users get a 403 on Company Profile.
2. Give `organization.company.approve` to at least one user **other than** the people who usually enter bank details. Until role management is available in the app, add the permission's id to the user's `directPermissions` in MongoDB:

   ```js
   // mongosh, connected to the HRMS database
   const p = db.permissions.findOne({ code: "organization.company.approve" });
   db.users.updateOne({ email: "approver@example.com" }, { $addToSet: { directPermissions: p._id } });
   ```

   The user has to log in again before the app sees the new permission.
3. `migrate:aadhaar` (after backup, dry-run first), in `server/` against each database: production: `npm run prod -- src/scripts/migrateAadhaarLast4.js --dry-run`, check the counts, then `npm run prod -- src/scripts/migrateAadhaarLast4.js`. It keeps only the last 4 digits of each employee's Aadhaar number and removes the stored full number (employees saved before only the last 4 were kept). It prints counts, never a number. For the dev database: `npm run migrate:aadhaar -- --dry-run`.

**Two-person rules (enforced by the server):**
- The person who submitted a bank account change can't approve it, reject it, or mark the account verified or failed.
- The person who uploaded a document can't verify or reject it.
- A bank account with a request waiting for approval (new account, edit or close) is locked: further edits and close requests are refused with "A change is already waiting for approval." Only the person who submitted the request can withdraw it. Withdrawing a change to an approved account leaves the live details as they were; a withdrawn new account stays as "Withdrawn" and can be edited and resubmitted.
- Closing a bank account is a request like any change and needs the same approval. Closed accounts are kept, never deleted, and listed under "Closed accounts". The primary account can't be closed; make another account primary first.

## PIN code directory (address lookup)

Address forms fill Country, State, District, Locality and City from the PIN. The data is a file in the repository, `server/src/data/pincodes.json` (or `pincodes.json.gz` when it is over 5 MB). The server loads it into memory on the first lookup (`GET /api/organization/pincode/:pin`, any signed-in user) and calls no outside service. Without the file, lookups answer `200 { "available": false, "pin": "…" }` (not an error, so the browser console stays clean) and the form shows "PIN lookup isn't available on this server. Type the address by hand." An invalid PIN is a 400 and an unknown PIN a 404. The file is read when the server starts its first lookup, so restart the server after adding or replacing it.

| | |
| --- | --- |
| Dataset | [All India Pincode Directory till last month](https://www.data.gov.in/resource/all-india-pincode-directory-till-last-month) (resource `5c2f62fe-5afa-4119-a499-fec9d604d5bd`) |
| Publisher | Department of Posts, Ministry of Communications, Government of India, on data.gov.in |
| Licence | [Government Open Data License - India (GODL)](https://www.data.gov.in/Godl): free to use with attribution |
| Downloaded from | <https://raw.githubusercontent.com/dropdevrahul/pincodes-india/main/pincode.csv>, a GitHub republication of the data.gov.in CSV of this dataset (same columns, same GODL data), used because the data.gov.in download wasn't working. It is not published by the Department of Posts itself. |
| Current file | Built 2026-12-05: 157,126 post offices, 19,300 PINs. The republication carries no dataset date, so `datasetUpdated` is empty. |
| What is kept | Per PIN: state, district(s) and post office names (suffixes like "B.O"/"S.O" removed). Coordinates and office types are dropped. |

The source URL, licence, dataset date and build date are stored in the file's `source` field; a CSV taken from a republication also records its URL and a note in `source.downloadedFrom`.

**Refreshing the data** (from `server/`; then commit the new file):

```bash
DATA_GOV_IN_API_KEY=<your key> npm run build:pincodes   # download through the data.gov.in API
npm run build:pincodes -- --csv path/to/download.csv     # or from a CSV downloaded from the dataset page
# or from the republication (how the current file was built; keep the CSV outside the repo):
npm run build:pincodes -- --csv path/to/pincode.csv --source-url https://raw.githubusercontent.com/dropdevrahul/pincodes-india/main/pincode.csv
```

Optional LGD villages and urban areas: add `--lgd-csv <file>` (repeatable) with the "Pincode to Village Mapping" and/or "Pincode to Urban Mapping" downloads from the [Local Government Directory](https://lgdirectory.gov.in). Columns are found by name (a PIN column, and `Village Name (In English)` or a local body / urban area name). PINs the post office data doesn't have are skipped, and names already listed as post offices are dropped. Without `--csv` or an API key, `--lgd-csv` adds the places to the existing data file. Without `--lgd-csv`, nothing is added: the current file has no LGD places.

Get an API key by signing in at data.gov.in (My Account → API Key). The public sample key shown in data.gov.in's documentation returns only 10 records per request, so it can't build the file. The key is only needed for this script; the server doesn't use it.

**How the form fills an address** (`client/src/components/form/addressLookup.js`):
- Only empty fields, or fields filled by an earlier lookup, are filled. A field the user typed in is never replaced. An address that opens with a PIN isn't refilled just by opening it.
- Locality: filled with the PIN's only post office; with several, the one named in address line 1 or 2 or in the address read from the registration proof (whole words, any case). Otherwise it is left for the user (required when the PIN has several post offices). A locality the user picked or typed is never replaced.
- The Locality field is a searchable combobox (`Combobox.jsx`): typing filters the suggestions (names starting with the text first, then a word starting with it, then any match), and any text is accepted. Each suggestion is tagged with where it came from.
- District: the PIN's district; a PIN that spans several districts shows a District choice. City defaults to the district.

**Locality suggestions** (`GET /api/organization/pincode/:pin/localities`, any signed-in user; `server/src/modules/organization/services/localityService.js`) returns `{ pin, available, localities: [{ name, source, district?, count? }] }`, at most 200, in this order:

1. `post_office`: the PIN's post offices from the data file (shown as "Post office"). Once a district is chosen for a PIN in two districts, the other district's post offices are hidden.
2. `saved`: localities already saved for the PIN in company addresses and locations ("Used before"), most used first. Employee addresses will be added later; they have no locality field yet.
3. `village` / `urban`: LGD places, when the data file was built with `--lgd-csv`.

A name appears once, ignoring case and spacing, under its first source. The post offices and LGD places come from memory. The saved localities come from one aggregation over `CompanyAddress` with `Location` unioned in, served by the indexes `pin_locality` (`{ pin, locality }`) and `postal_code_locality` (`{ address.postalCode, address.locality }`). An invalid PIN is a 400. A PIN missing from the data file still lists saved localities. The browser keeps suggestions for a minute.

## Expiry reminders (Render Cron Job)

`server/src/scripts/runExpiryReminders.js` finds DSCs, active registrations and documents that expire within 30 days. It creates an in-app notification (bell icon) for every active user with `organization.company.manage` 30, 15 and 7 days before each expiry. Each notification links to the section where the item is fixed. Each reminder is sent only once, even if the job runs twice. A renewed expiry date starts a new set of reminders.

Create a **Cron Job** in Render with these settings:

| Setting | Value |
| --- | --- |
| Repository / Branch | Same as the backend web service |
| Root Directory | `server` |
| Runtime | Node (version from `package.json` `engines`: 22.x) |
| Build Command | `npm ci` |
| Command | `npm run reminders:expiry` |
| Schedule | `30 3 * * *` (Render schedules run in UTC: 03:30 UTC = 09:00 IST) |
| Environment | `MONGO_URI`, the same value as the web service. Link the web service's environment group if you use one. |

The job only reads company data and writes notifications, so it needs no encryption key or JWT secret. Render bills cron jobs for their run time, so check your plan's pricing.

**First run on an existing database:** the script replaces the old notification index `unique_late_arrival_notification` with `unique_late_arrival_notification_v2`, which covers late arrivals only. The old index would block a second expiry notification. The web server creates the new index when it starts; the script drops the old one.

**Manual and test runs** (from `server/`, with `MONGO_URI` set):

```bash
npm run reminders:expiry               # send today's reminders
npm run reminders:expiry -- --dry-run  # list what is due; writes nothing
```

The dry run ignores reminders already sent, so it shows every item in its 30-, 15- or 7-day window. The job exits with a non-zero code on failure, so Render marks the run as failed. If delivery fails, the run's reminders are not marked as sent, so the next run retries them.

Email reminders are not implemented yet.
