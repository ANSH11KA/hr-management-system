# Access control screens and backend foundation (closing Days 1 and 3)

Status: approved; not started. Work on branch `phase-0-foundation`.
Read CLAUDE.md first. Order: part A steps 1-10, then B6, then B7.
Every step: tests, smoke checks where relevant, ESLint on changed client
files, client build, one commit per step (`git commit -F <file>`), push
with the usual checks (CLAUDE.md) every 3 steps. Never touch production.
Standing OK: `npm run init:permissions` (dry run first) and `npm run
smoke:dev` on hrms_dev only.

## Audit (before starting)

| Item | State | Proof |
|---|---|---|
| Role model (code, name, permissions, isSystem, isActive, unique code + case-insensitive name) | Done | `server/src/modules/users/models/Role.js` |
| RoleAudit (append-only, before/after snapshots) | Model only: nothing writes it; covers role changes, not user access | `users/models/RoleAudit.js`; no `RoleAudit.create` anywhere |
| role.read, role.manage, user.access.manage | In the catalogue and on HR, but no route uses them | `users/permissionDefaults.js` (access_control group) |
| Effective permissions (roles + direct grants, denial wins) | Done | `users/services/permissionService.js` (`getUserPermissionCodes`) |
| Where a permission comes from | Only per permission in `grantPermission.js --list` | `users/services/permissionGrant.js` (`describeHolders`) |
| Role API | Missing | no role routes in `routes/index.js` |
| User access API | Missing | only the script changes `directPermissions`; nothing sets `deniedPermissions` |
| Safety rules | Missing | no sensitive list (`NOT_GRANTED_BY_DEFAULT` is the nearest) |
| Plain descriptions per permission | Missing (name + module only) | `PERMISSION_DEFINITIONS` |
| Roles / User access / Role audit pages | Missing | nothing in `client/src` |
| grantPermission.js audit | Missing | `server/src/scripts/grantPermission.js` |
| init:permissions vs HR changes | Resets system roles to defaults; safe only if HR edits custom roles (to prove with a test) | `server/src/scripts/initializePermissions.js` |
| routes/index.js split | Missing (about 1270 lines) | `server/src/routes/index.js` |
| Structured logging | Missing (console.*) | `server/src/app.js`, `middleware/error.js` |

## Part A: access control screens

1. **Catalogue details.** A plain description and a module label for every
   permission. A `SENSITIVE_PERMISSIONS` list: `payroll.*`, `salary.*`,
   `dsc.secret.read`, `organization.company.approve`,
   `performance.review.finalise`. A test that every permission has a
   description.
2. **AccessAudit.** A new append-only collection (use
   `shared/utils/appendOnly.js`) for user access changes: who, when,
   target user, action (role assigned or removed, grant, deny, removal of a
   grant or denial), before / after, reason. Script entries record
   `via: "script"`, the OS account that ran it and the database name
   (performer user is null). RoleAudit stays for role changes.
3. **Role API** (`role.read` to read, `role.manage` to change): list, view,
   create custom, copy an existing role, edit permissions, deactivate /
   reactivate. System roles (hr, manager, employee) are read-only here and
   stay managed by init:permissions; HR customises by copying one into a
   custom role. RoleAudit written in the same transaction. A test that
   init:permissions only touches system roles and a re-run keeps custom
   roles.
4. **User access API** (`user.access.manage`): assign or remove a role,
   grant or deny one permission, remove a grant or denial, effective
   permissions with the source of each (role, direct grant, denial).
5. **grantPermission.js** writes AccessAudit through the same rules code;
   `--reason` is required for sensitive permissions.
6. **Audit API**: role and access entries together, filters (date range,
   actor, target user, role, permission, action), paging, CSV. Entries can't
   be edited or deleted.
7. **Roles page** (client): list, create, copy, permissions as checkboxes
   grouped by module with plain descriptions, deactivate; system roles
   read-only.
8. **User access page** (client): roles, grants, denials, effective
   permissions with sources; a reason box for sensitive changes.
9. **Role audit page** (client): who, when, before and after, filters.
10. **Smoke checks** for all of part A, then push.

### Safety rules (server-enforced; decisions approved)

- Nobody changes their own role or permissions.
- Nobody grants what they don't hold. This also covers roles: you can't add
  a permission to a role, or assign a role, that gives more than you hold.
  Consequence: HR doesn't hold payroll.*, salary.*, dsc.secret.read etc. by
  default, so their first grants still go through grantPermission.js.
- Sensitive permissions: granting, denying and removing (directly or
  through a role that contains one) need a typed reason and notify every
  other active holder of `user.access.manage` through the bell.
- The last active user holding `role.manage` can't lose it: a role change,
  a denial, deactivating the role or deactivating that user are refused.
- Deactivating a role that users hold is allowed, after showing how many
  users lose access; refused if it breaks the previous rule.

## Part B: backend foundation (Day 1)

6. **Split routes/index.js** into one route file per module, mounted from
   index.js. Pure refactor: first add a test that records every route
   (method, path, middleware names) into a table, and require the table to
   be identical before and after the split.
7. **Structured logging.** One logger. A request id on every request and in
   every error response. Per request: method, path, status, duration, user
   id. Errors with stack traces server-side only. Never log passwords,
   tokens, salary amounts, Aadhaar, PAN, bank numbers or DSC secrets (a test
   with a redaction list). Log level from env.

## Notes for a new session

- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  Write message files with `[IO.File]::WriteAllText` (no BOM).
- Known older client lint errors (don't block): Layout.jsx 2,
  Employees.jsx 15, Dashboard.jsx 1, EmployeeTransfers.jsx 6.
- `routes/index.js` uses CRLF line endings.
- Permission middleware sets `req.permissions`; `findUsersWithPermission`
  returns user id strings; notifications go through the shared notify
  service (bell).
