# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Full-stack HRMS (employees, attendance, daily activity reports, leave, tasks, payroll, performance, policies, announcements, organization structure). Two independent npm projects; there is no root `package.json`, so run every `npm` command from inside `server/` or `client/`.

- `server/`: Node 22, Express 5, Mongoose 9, ES modules (`"type": "module"`, imports need explicit `.js` extensions)
- `client/`: React 19 + Vite 8, React Router 7, Tailwind CSS v4 (via `@tailwindcss/vite`), Axios, plain JS/JSX (no TypeScript)

## Commands

```bash
# server/
# Every command below uses the dev database hrms_dev (.env.development.local), unless noted.
npm run dev                # nodemon, http://localhost:5000
npm start
npm run seed               # DESTRUCTIVE: wipes users/employees/attendance/DARs/leaves, then creates demo users
                           # dev databases only (EXPECTED_DB_NAME must match; never production, no override)
                           # prompts for the DB name (`-- --yes` skips it); prints a new random demo password once:
                           # put it in .env.development.local as DEMO_PASSWORD (used by smoke:dev)
npm run init:permissions   # upserts the Permission/Role catalogue (src/scripts/initializePermissions.js); -- --dry-run first
npm run link:roles         # links users to their role's Role document (User.roles); -- --dry-run first; idempotent
                           # every script that connects runs through src/config/runScript.js (timeouts, "Done. Disconnected.", exit codes)
npm run migrate:aadhaar    # keep only the last 4 Aadhaar digits (-- --dry-run first)
node src/scripts/resetPassword.js <email>   # set one user's password on hrms_dev (typed twice, hidden; never printed)
npm run backup:db          # read-only mongodump of hrms_dev to C:\hrms-backups\<db>-<yyyy-mm-dd-hhmm> (IST)
                           # prints only the db name, folder and per-collection counts; URI goes in a temp --config file

# PRODUCTION (asks you to type the database name first; see Environment)
npm run dev:prod                          # the API on the production database
npm run prod -- src/scripts/<script>.js   # a script on production, e.g. src/scripts/migrateAadhaarLast4.js --dry-run
npm run prod -- src/scripts/backupDatabase.js   # back up production (read-only) before any production script
npm run prod -- src/scripts/resetPassword.js <email>          # set one user's password (typed twice, hidden; never printed)
npm run prod -- src/scripts/resetPassword.js --list-default   # read-only: emails still on the old demo password
npm run prod -- src/scripts/grantPermission.js <email> <permission> --reason "why"           # direct grant, e.g. dsc.secret.read
npm run prod -- src/scripts/grantPermission.js --revoke <email> <permission> --reason "why"  # removes the direct grant only
                           # --reason is required for sensitive permissions; every grant/revoke is in the access audit
npm run prod -- src/scripts/grantPermission.js --list <permission>             # read-only: who has it and how
npm run prod -- src/scripts/listPlaceholderEmails.js     # read-only: accounts with placeholder emails, and the setUserEmail command for each
npm run prod -- src/scripts/setUserEmail.js <current> <new> --dry-run   # change a sign-in email (any role); ends its sessions; audited
npm run prod -- src/scripts/createFirstHr.js <email> --name "..." --dry-run   # fresh installation only: refuses if an active HR exists
npm run prod -- src/scripts/setUserActive.js <email> --deactivate|--activate --dry-run   # any account; deactivating ends its sessions; never the last role.manage holder
                           # both: dry run first; the real run asks for the database name again; see docs/DAY7_PLAN.md "Handover to the company"
npm test                   # node --test test/*.test.js (server/test/)
npm run smoke:local        # the usual API smoke run: fresh hrms_smoke on the LOCAL MongoDB (127.0.0.1), seeded, own API on :5006
                           # (SMOKE_LOCAL_PORT), dropped afterwards (-- --keep keeps it); writes nothing to Atlas; about 1 minute
npm run smoke:dev          # the same checks against hrms_dev (Atlas), on purpose only (e.g. one final run before a deploy);
                           # needs npm run dev running; its test data stays in hrms_dev

# client/
npm run dev                # http://localhost:5173
npm run build
npx eslint .               # ESLint is configured (eslint.config.js) but has no npm script
```

The server has a `node --test` suite in `server/test/`. The client has no tests.

## Working rules

### Usual pre-push checks

"Push with the usual checks" means running all of these first:

1. `git fetch`, then confirm the branch isn't behind its remote.
2. Server tests: `node --test` in `server/`.
3. Client build: `npm run build` in `client/`.
4. ESLint on changed client files only: `npx eslint <changed files>`. The 54 older client lint errors are known and get fixed separately, so they don't block a push.
5. Server import check: import only `src/routes/index.js`.
6. Secrets scan of the lines added in the diff (keys, tokens, passwords, `.env` contents).
7. No file being pushed is larger than 50 MB.

### Pushing

- Push the current branch only.
- Never force-push.
- Never push to `main`.

### Safety during checks

- Never run scripts in `server/src/scripts/`, and never connect to a database, unless explicitly asked.

### Committing

- On Windows/PowerShell, commit with a message file (`git commit -F <file>`), not inline `-m` text.
- Commit each finished step separately.

### Specs

- `docs/COMPANY_PROFILE_SPEC.md`
- `docs/COMPANY_PROFILE.md`

### Environment

Both server env files are git-ignored and have the same keys (see `.env.example`): `PORT`, `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL` (comma-separated allowed origins; `localhost:5173` is added automatically outside production), `DAR_REVIEW_HOURS`, `DAR_REOPEN_HOURS`, `EMPLOYEE_DATA_KEY` (base64 32-byte key used to encrypt sensitive employee fields in `modules/employees/utils/employeeEncryption.js`), `DSC_SECRET_KEY` (optional base64 32-byte key, no fallback, for DSC token passwords / e-KYC PINs / download keys in `shared/utils/dscSecret.js`; unset means those secrets can't be stored or shown).

- `server/.env.development.local`: the **default** for every local process (`npm run dev`, `npm start`, the seed, every script). Database `hrms_dev`, `EXPECTED_DB_NAME=hrms_dev`, its own `JWT_SECRET`; `EMPLOYEE_DATA_KEY` / `COMPANY_DATA_KEY` are the production ones (the dev data is encrypted with them).
- `server/.env.production.local`: production (database `hrms`). Loaded only through `npm run dev:prod` or `npm run prod -- <script>` (`scripts-dev/prod.mjs`), which print the database name and ask you to type it; anything else that asks for production is refused. The seed never runs on production, even through these.
- There is no `server/.env`. Loading is in `src/config/loadEnv.js` (rules in `envTarget.js`), imported first by `app.js`, `seed.js` and every script. When `MONGO_URI` is already in the environment (Render), no file is loaded.

Every process that connects prints the database name first and refuses to connect if `EXPECTED_DB_NAME` is set and differs (`src/config/dbGuard.js`).

`client/.env`: `VITE_API_URL` (e.g. `http://localhost:5000/api`). Embedded at build time; restart Vite after changes.

`server/src/config/dns.js` is imported first in `app.js` and `seed.js` to force public DNS so `mongodb+srv` SRV lookups work on restrictive networks.

## Backend architecture

- `src/app.js`: helmet, CORS allow-list, 100kb JSON limit, rate limit on `/api/auth/login`, mounts everything under `/api`, then `notFound` / `errorHandler`.
- `src/routes/`: one file per module (`<module>.routes.js`), mounted in order from `src/routes/index.js`; middleware used by several files is in `src/routes/shared.js`. Each route is a middleware chain: `protect → requirePermission("code") → requireEmployeeProfile / requireManagerProfile → [upload middleware] → controller`. `test/routeTable.test.js` compares every route (method, path, middleware chain) with `test/fixtures/routeTable.json`; after an intended route change re-record it with `UPDATE_ROUTE_TABLE=1 node --test test/routeTable.test.js`. Tests that check route declarations read them through `test/helpers/routeSource.js`.
- `src/modules/<feature>/{controllers,models,services,utils}`: feature-based modules. Controllers are wrapped with `wrap()` from `src/shared/utils/wrap.js` so async errors reach the error handler. Larger features (employees, leave, attendance, tasks, announcements, organization) put business logic in `services/`; others still keep it in controllers.
- `src/middleware/error.js`: central error mapping (Mongo duplicate key → 409, CastError/ValidationError → 400, etc.). Throw errors with a `.status` < 500 to send their message to the client; 5xx messages are replaced with "Server error". Every error body also carries `requestId`.
- Logging: `src/shared/utils/logger.js` is the one logger (JSON lines; `LOG_LEVEL` = error/warn/info/debug/silent, `LOG_FORMAT=pretty` for readable lines). It redacts passwords, tokens, salary amounts, Aadhaar, PAN, bank numbers and DSC secrets (list in `test/logger.test.js`). `middleware/requestContext.js` gives each request an id (`X-Request-Id`) and logs method, route path, status, duration and user id. Server code uses `logger`, never `console` (a test enforces it); scripts and `src/config/` still print with console.
- `src/shared/utils/time.js`: business timezone is **Asia/Kolkata**. Attendance/DAR dates are stored as `YYYY-MM-DD` strings in IST; timestamps are UTC. Use these helpers (`todayStr`, `isValidDateStr`, …) rather than `new Date()` arithmetic.
- `src/shared/utils/rules.js`, `payrollCalculator.js`: the `RULES` constants (weekly offs, late counts), month/leave-date helpers and missed-day computation, plus payroll math.

### Auth and authorization

- JWT in `Authorization: Bearer`. `protect` (`middleware/auth.js`) reloads the user on every request (so deactivation takes effect immediately), populates `roles`, and attaches `req.user` and `req.employee` (the Employee doc linked via `Employee.user`; may be null for HR accounts).
- Roles: `hr` (admin), `manager`, `employee`. In routes, `admin`/`hrOnly` both mean `authorize("hr")`. `authorize` checks both the legacy `User.role` string and the newer `User.roles` (Role refs).
- An RBAC layer is being introduced: `Role` / `Permission` models, `User.directPermissions` / `deniedPermissions` (denials win), `permissionService.getUserPermissionCodes/hasPermission`, and `requirePermission("code")` in `middleware/permission.js`. Only a few routes use it so far; most still use role-based `authorize`. Permission codes are defined in `scripts/initializePermissions.js`.
- Managers' data scope is their direct and indirect reports (via `Employee.manager`); identity always comes from `req.user`/`req.employee`, never the request body.

### Uploads

Multer disk storage under `server/private_uploads/` (git-ignored), served only through authenticated controller endpoints (e.g. employee documents/profile pictures, policy files). See `middleware/employeeUpload.js`, `middleware/policyUpload.js`.

### Repo clutter

`server/*-backup/` directories (`controller-migration-backup`, `leave-service-refactor-backup`, etc.) are snapshots from refactors, not live code. `backend-structure.txt` / `frontend-structure.txt` and the project-structure section of `README.md` describe the old pre-module layout.

## Frontend architecture

- `src/App.jsx` defines all routes. `ProtectedRoute` gates login, and nested `<ProtectedRoute role="hr|employee|manager" />` gates role-specific pages; `Layout` renders role-specific navigation.
- `src/api.js` is the Axios instance actually in use: base URL from `VITE_API_URL`, attaches the token from `localStorage`, redirects to `/login` on 401, and exports `errMsg(error)` for displaying server messages.
- Auth state: `context/AuthProvider.jsx` + `hooks/useAuth.js`.
- Most pages live in `src/pages/`; the organization feature uses `src/modules/organization/{pages,services}`. Feature components are under `src/components/<feature>/`, data hooks in `src/hooks/`.
- **Empty placeholder files**: everything in `src/app/` (guards, providers, routes), `src/layouts/`, `src/services/`, and `src/components/ui/` is currently 0 bytes, scaffolding for a planned restructure. Don't import from them assuming they work.

## Deployment

Backend on Render (root `server`, `npm start`, sets `trust proxy`), frontend on Vercel (root `client`; `vercel.json` rewrites all paths to `/` for SPA routing), MongoDB Atlas.
