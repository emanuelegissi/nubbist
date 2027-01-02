# Nubbist

The React and Mantine shell in `apps/web` supports local sign-in and
sign-out through the Fastify service in `apps/server`. Choose **Open the demo**
to explore the public synthetic training and organizational examples.
See the
[development plan](docs/Nubbist-development-plan.md) and [project instructions](AGENTS.md).

## Getting started

Use the Node.js 24 LTS version in `.nvmrc` (with nvm, run `nvm install`
and `nvm use`). From the repository root, run

```sh
npm ci
npm run dev
```

Open [the development shell](http://127.0.0.1:5173). Vite provides React
hot reload and proxies `/api` to Fastify on `127.0.0.1:3000`. Node watches
the server sources and restarts Fastify on edits. Stop both with Ctrl+C
before running the compiled app.

For a production build, run these commands from the repository root.

```sh
npm run build
npm start
```

Use HTTPS for deployment. To try the compiled shell locally over HTTP,
use `npm start -- --loopback-http` instead of `npm start` and open
[the compiled shell](http://127.0.0.1:3000). Fastify serves the built assets
and API from one local process.

## Sign in or open the demo

At `/`, the shell checks `GET /api/auth/me` before showing the sign-in form
or the signed-in username and **Sign out**. For a new instance, run
[`npm run setup-owner`](#one-time-local-setup) once from a local terminal.
Enter your credentials and press Enter or **Sign in**. The language switch
offers English and Italian before sign-in. Its selection lasts for the
current page and is separate from the signed-in profile.

The shell restores the session on refresh using the HttpOnly cookie.
It keeps identity in React state and writes neither passwords nor session
data to browser storage. While signed in it checks the session every 30
seconds in a visible tab and on focus, page restoration or return to the tab.
An expired or revoked session returns to sign-in. Connection failures offer
a retry. Too many login attempts disable submission for the server's
`Retry-After` interval. A failed sign-out leaves the action available to retry.

Any signed-in user can choose **Change password** on the account screen.
Enter the current password and the new password twice. Success signs you out
on every device. Sign in again with the new password. For a forgotten
password, contact another active owner.

Choose **Open the demo** from either screen or visit `/?demo` directly.
The demo is public and independent of the session. Opening it does not
sign you out. Select the Nubbist logo to return to the account screen.
The demo uses separate fixtures and never reads the document registry.

The demo requests `GET /api/health` on load and on **Check again**.
A response of `{"status":"ok"}` confirms the server is reachable. This
check does not open a database.

## Language and regional format

After sign-in, choose **Language** and **Regional format** independently.
The example shows the resulting number and date formats. Changes save
immediately to the current account and survive sign-out and server restarts.
Choose **Automatic** for either setting to remove just that override.

Each setting uses the first supported value from the saved profile, the
browser's ordered language list and the instance defaults, then falls back
to English and US formatting. Before sign-in the profile step is skipped.
Messages use `en` or `it`, including regional matches such as `it-CH` for Italian.
Formats currently support `en-US` and `it-IT`. An unsupported regional format
does not prevent a language match. Settings do not change document text,
database content, formula names or time zones.

The public demo starts from browser settings and uses its own English/US
and Italian/Italy presets. It never reads or writes a user's profile.
Switching presets updates live widgets. Number edits continue to parse
with the format in effect when the editor opened.

The React-free `@nubbist/i18n` workspace shares preference resolution,
native Intl formatting and bundled i18next resources. The shell uses
react-i18next. Common messages live in `packages/i18n/locales`, shell messages
in `apps/web/locales` and widget messages in each widget's `locales` folder.
Keep English and Italian keys and named placeholders in sync. Missing
translations fall back to English. No catalog requests are needed at runtime.

## Home database and first owner

Both startup modes initialize `.nubbist/home.sqlite` before opening the demo
databases or listening for requests. Fastify keeps home open until shutdown.
Playwright uses `npm start -- --memory` to keep all three
databases in memory. To reset a demo, stop the server and remove only its
`training.sqlite` or `units.sqlite` file. Keep `home.sqlite` intact.

Schema version 1 stores users, groups, many-to-many memberships and a single
instance settings row. Users and groups have immutable text IDs independent
of their names. The reserved `owner` group starts empty and cannot be renamed
or deleted. Once it has an active member, add another active owner before
removing or deactivating the last one. No accounts or credentials are seeded.

The instance defaults to language `en` and locale `en-US`. User overrides
are nullable. The demo uses its existing browser preferences independently of login.

Home migrations live in `apps/server/src/home.ts`. Append SQL in order,
without transaction statements. The SQLite adapter commits all pending
steps and their `PRAGMA user_version` updates together. A failure rolls back
the batch and stops startup. A current home needs no writes. If the schema
is newer, use a compatible server build and leave the version marker intact.

### One-time local setup

From the repository root, use an interactive terminal on the host. Keep
`.nubbist/` accessible only to the account running Nubbist. Setup can run
before the first server start and needs no running service or build.

```sh
npm run setup-owner
```

Enter a username, a nonempty password and its confirmation. Both password
entries are hidden. The command trims the username and preserves password
whitespace. Never pass credentials on the command line. Ctrl+C cancels
input. If confirmation fails, run the command again.

Home schema version 2 adds `local_credentials`. The upgrade preserves existing
users and memberships without assigning passwords. Setup creates a user,
credential and membership in the existing `owner` group in one transaction.
Any existing owner membership blocks setup, including an inactive member
or an owner migrated without credentials. Concurrent attempts can create
only one owner. There is no HTTP setup route or password recovery command.

Credentials use asynchronous Node.js scrypt. Profile 1 stores the algorithm,
version, work factors (`N=131072`, `r=8`, `p=1`), a random 16-byte salt and
a 32-byte derived key. Verification rejects unknown profiles and compares
keys with `timingSafeEqual`. Creating an owner does not restrict access to
the synthetic demo.

New usernames and passwords must fit single-line browser inputs. Each
field can occupy up to 16 KiB as a UTF-8 JSON string, including quotes
and escapes. Login and self-service password change accept up to 33 KiB
for the pair and JSON keys. Administrative creation and reset retain their
16 KiB request limits.

### Authentication API

Home schema version 3 adds server-side sessions.
Use the same origin as the shell. Send credentials only in the JSON request
body. Never put passwords or tokens in URLs or logs.

| Request | Successful response |
|---|---|
| `GET /api/auth/defaults` | 200 with instance `language` and `locale`, available before sign-in |
| `POST /api/auth/login` with JSON fields `username` and `password` | 200 with the profile and a new session cookie |
| `GET /api/auth/me` | 200 with the current active user's profile |
| `POST /api/auth/preferences` | 200 with the updated profile for the current session |
| `POST /api/auth/password` with `currentPassword` and `newPassword` | 204, changes the current user's password, revokes all their sessions and clears the cookie |
| `POST /api/auth/logout` without a body | 204, revokes the presented session and clears the cookie |

The profile contains `id`, `username`, `language`, `locale` and the boolean
`isOwner`. The latter reflects active ownership at request time and controls
navigation only. Send one or
both preference fields as JSON. For example, `{"language":"en","locale":"it-IT"}`
selects English messages and Italian formats. Sending `{"locale":null}`
resets only the format. Unsupported values, unrelated keys and empty
updates return 400. The shell sends the URL-encoded current ID in
`X-Nubbist-User` to detect a changed account in another tab. A mismatch
returns 409. Only the server session determines which user can be updated.

Authentication and administration writes require an exact matching
`Origin` including scheme and port.
The Vite proxy preserves Host so Origin checks work in development.
Missing or foreign origins return 403. Authentication failures return a
generic 401. Authentication responses use `Cache-Control: no-store`.
For a signed-in password change, the server verifies the current password
and checks the session again inside the credential transaction. A wrong
current password returns 400 (`incorrect_password`). The browser checks
confirmation locally. The account ID header also guards this operation.

The server allows five login attempts per peer IP and five self-service
password change attempts per account per fixed minute. These routes share
a limit of two concurrent password checks across the instance. A 429 includes `Retry-After`.
Limits are in memory and reset on restart. Clients behind a reverse proxy
share the proxy's login limit. Forwarded IP headers are ignored.

**Deployment requires HTTPS.** Terminate TLS at a trusted reverse proxy
that validates and preserves the public Host, passes Origin unchanged and
keeps the loopback backend private. Use `npm start` without development
flags. The `__Host-nubbist` cookie uses `Secure`, `HttpOnly`, `SameSite=Strict`
and `Path=/`. Keep cookies and authentication bodies out of proxy logs.

**Local HTTP development** uses `npm run dev` or, after building,
`npm start -- --loopback-http`. This explicitly enables a separate
`nubbist_dev` cookie without `Secure` only for loopback peers and hosts.
Do not expose this mode through a reverse proxy.

A session lasts eight hours from login and survives a server restart.
Home stores only the SHA-256 digest of a random 32-byte token, the user ID
and the expiry in Unix milliseconds. Login replaces the presented session
and removes expired rows. Expiry is enforced on every lookup. Deactivation
and credential changes revoke all sessions for that user. Identity lookup
does not confer document permissions.

## Owner administration

Active owners can select **Administration** on their account screen
(`/?admin`). The screen uses the account language and regional formats.
Use **Back to account** to change preferences or sign out.

- **Users** lets you search by username, create an account with an initial
  password and use the row menu to rename, activate or deactivate it,
  reset its password, revoke sessions or edit group memberships.
- **Groups** shows member counts and lets you create groups, rename them,
  manage members and delete empty groups. The protected `owner` group
  cannot be renamed or deleted. Before removing or deactivating the last
  active owner, add or activate another owner.
- **Documents** lists registered documents by name and stable ID. Use
  **Refresh** to see changes by other owners.

Each membership change requires confirmation and takes effect immediately.
The screen reloads both lists after each successful change. Use **Refresh**
to see changes made elsewhere. If the session ends or ownership is lost,
the next identity check or denied administration request clears the screen.
Closing a password dialog clears both password fields.

### Upload and review a document

1. Open **Administration → Documents**. Enter a display name and choose a
   [standalone SQLite backup](#internal-sqlite-snapshot-staging). Select
   **Upload**. The server limit defaults to 64 MiB. Keep the page open
   until the result appears.
2. Select **Review** on the pending registration. Expand each table or view
   with Enter or Space to inspect keys, column types, relationships, warnings
   and SQL definitions. This report describes the schema at import time.
   Names and definitions stay in their authored language. Escape closes
   the report without changing state.
3. Choose **Activate document** to allow admission through existing grants.
   An unavailable report blocks activation. **Return to review** suspends
   access and retains grants for reactivation.

The shell waits up to five minutes for an upload. If the result is uncertain,
it clears the selection and refreshes the list. Check the ID and registration
time before trying again, since names can repeat. If cleanup is pending after
a successful import, keep the registration and follow the
[recovery instructions](#internal-document-import-and-recovery).

### Manage document admission

In **Administration → Documents**, check the document ID and select
**Access**. Choose **Grant** or **Revoke** beside a user for direct admission
or beside a group for all current members. Each change saves immediately.
Pending documents stay closed until activation. Review retained grants
before reactivating a document.

The user list shows direct grants and names the groups that also grant
admission. Revoking one grant leaves any other grants in effect. Inactive
users cannot sign in. Use **Refresh** in the dialog to check changes made
elsewhere. Before deleting a group, revoke its grants on all documents,
including those pending review, and remove its members.

Admission controls visibility in the [signed-in directory](#signed-in-directory).
Business record permissions are separate. The public demo remains independent.

### Administration API

These endpoints require a valid session and current membership in the
protected `owner` group. The server checks active ownership on every
request and checks again inside each write transaction. Membership changes
apply to existing sessions immediately. The shell includes the same
`X-Nubbist-User` header as preference updates. A mismatch returns 409
(`account_changed`) and prompts the shell to check the session again.

Use the same cookie and Origin rules as the authentication API. The paths
below are relative to `/api/admin`. Path parameters are stable IDs. Send
the listed fields as JSON, without additional properties.

| Method and path | Request and result |
|---|---|
| `GET /users` | Returns an array of users with `id`, `username` and boolean `active` |
| `POST /users` | Supply `username` and `password` to create an active user with no memberships |
| `PATCH /users/:id` | Supply either `username` to rename or boolean `active` to activate or deactivate |
| `POST /users/:id/password` | Supply `password` to set a fresh local credential and revoke existing sessions |
| `DELETE /users/:id/sessions` | Revoke every session for this user |
| `GET /groups` | Returns `groups` with `id` and `name`, and `memberships` with `groupId` and `userId` |
| `POST /groups` | Supply `name` to create an empty group |
| `PATCH /groups/:id` | Supply `name` to rename a group |
| `DELETE /groups/:id` | Delete an empty, unprotected group after revoking its document grants |
| `PUT /groups/:id/members/:memberId` | Add a user by ID |
| `DELETE /groups/:id/members/:memberId` | Remove a user by ID |

Reads return 200. Creation returns 201 with the new user or group. Other
successful writes return 204. Repeating a membership addition or removal
has no further effect. Names are trimmed and unique within their respective
tables. Passwords must be nonempty and are never trimmed. Keep passwords
in JSON bodies and out of logs. Deactivation revokes all sessions.
Reactivation requires a fresh login. Users cannot be deleted. Groups
contain users only.

Failures use a stable `error` code. A missing or expired session returns
401 (`authentication_failed`). An authenticated non-owner receives 403
(`owner_required`), as does a failed origin check (`forbidden`). Invalid
input returns `invalid_request`. Missing targets return 404
(`user_not_found` or `group_not_found`). Conflicts return 409 with
`username_taken`, `group_name_taken`, `protected_group`, `group_not_empty`
or `last_active_owner`. Unexpected failures return 500 (`admin_failed`).

Home schema version 4 adds `admin_audit`. Each administration change
and its audit row commit together. The row contains the actor ID, action,
target ID, member ID for membership changes and Unix time in milliseconds.
Only actual changes produce entries. Reads, rejected requests and
unchanged values do not. Audit rows retain group IDs after deletion.
Passwords, credential material, cookies and request bodies are excluded.

## Internal document registry

Home schema version 5 adds `documents`. Every entry starts closed in
`pending_review`. Registration records the stable
user ID of the registering owner and the Unix timestamp in milliseconds.
Neither registration nor instance ownership grants access to contents.

The internal `documentRegistry(db, token)` service in
`apps/server/src/registry.ts` checks the live session and active owner
membership on every operation.

- `create(name)` returns a server-generated UUIDv4. Display names may repeat.
  Names are trimmed and must be nonempty. Dot segments, path separators and
  embedded control characters are rejected.
- `list()` returns registration metadata ordered by name and ID. `get(id)`
  returns one registration or `undefined` for an unknown valid ID.
- `report(id)` returns the import-time schema report for owner review.
  Home schema version 6 adds `documents.inspection_json`. Earlier entries
  retain their state and return `undefined` for the report.
- `rename(id, name)` preserves the ID, registering user, timestamp and state.
  Creation and effective renames commit with their `document.register` and
  `document.rename` audit entries. Unchanged names produce no audit entry.

`managedDocumentPath(id)` accepts only a canonical lowercase UUIDv4 and
derives `documents/<document-id>.sqlite` relative to the instance directory.
The registry accepts and stores no filesystem path. It creates no managed
file and opens no document connection.

## Internal SQLite snapshot staging

**Supply a consistent standalone SQLite snapshot.** Use a completed SQLite
backup or a standalone export from a stopped database. Never copy a live
main file in isolation or submit an image that depends on a WAL or journal.
The service cannot infer whether a missing sidecar held newer commits.

`stageSnapshot(home, token, bytes, { instanceDirectory, maxBytes })` in
`apps/server/src/snapshots.ts` takes a complete byte array. The server
supplies the existing private instance directory and a positive integer
byte limit (default 64 MiB). Staging accepts bytes only. It checks the
active owner session before staging and again before
returning success.

- Staging creates a private `.snapshot-<uuid>/` directory under the instance
  directory and writes `snapshot.sqlite` exclusively (0700 directory and
  0600 file on POSIX). SQLite opens only this copy, read-only, with
  defensive mode enabled, extension loading disabled and trusted schema off.
- Validation checks the exact page extent, runs `PRAGMA integrity_check` and
  `PRAGMA foreign_key_check`, and reads the original `application_id` and
  `user_version`. It closes the validation connection before returning.
- Success returns `ok: true`, the private `path`, both markers as
  `applicationId` and `userVersion` (bigints), and `dispose()`. The internal
  caller must dispose of the copy in a `finally` block after use. Never
  expose the path to clients. Failure removes the copy. Persistent server
  startup sweeps abandoned staging directories and their SQLite sidecars
  after binding the service port. Directories with unexpected names or
  extra files are left alone.
- Failures return `ok: false` and a stable `code`. Authorization uses
  `authentication_failed` or `owner_required`. Input and storage failures
  use `snapshot_empty`, `snapshot_too_large`, `snapshot_invalid` or
  `snapshot_storage_failed`. Reported integrity and foreign-key violations
  use `snapshot_integrity_failed` and `snapshot_foreign_key_failed`.

The input is already buffered and validation is synchronous. The HTTP
route enforces the same limit while receiving the body. Passing
these checks does not certify business rules. In a local read-only test,
SQLite returned `ok` for a row inserted with CHECK enforcement disabled.

Staging never registers a document, adds metadata, grants access or writes
under `documents/`.

## Internal schema inspection

Pass the original successful staging result to `inspectSchema(snapshot)`
in `apps/server/src/inspection.ts` before calling `snapshot.dispose()`.
Copied or disposed handles fail with `snapshot_unavailable`. Inspection
opens a fresh read-only connection to the private copy and closes it
before returning. Authorization remains at the staging boundary.

The internal `SchemaReport` lists main database sources in name order,
excluding SQLite's own `sqlite_` objects. Each source includes DDL, kind,
STRICT and WITHOUT ROWID flags, columns, ordered primary key, indexes,
triggers, foreign keys, compatibility and diagnostic codes. SQL definitions
and defaults are retained as text. The inspector reads no business rows.

| Compatibility | Structural meaning |
|---|---|
| `potentially_editable` | Ordinary table with a declared non-null primary key of integer or text affinity, including composite keys, and no outstanding column mapping requirement |
| `read_only` | View, missing primary key or a primary key with a nullable component |
| `requires_mapping` | Otherwise eligible table with an untyped column, STRICT ANY or unsupported key affinity |
| `unsupported` | Virtual or shadow table, unavailable column metadata or a reserved name collision |

A true INTEGER PRIMARY KEY supplies a non-null identity. An incidental
rowid never does. The inspector checks for a separate primary key index
to handle the [inline DESC exception](https://sqlite.org/lang_createtable.html#rowid).
It reports UNIQUE constraints, partial predicates in index SQL, expression
terms and auxiliary index columns without choosing an alternative key.
Hidden columns appear only in `hiddenColumns`. Primary keys and generated
columns are excluded from updates. The `writable` flag describes structural
eligibility only. It grants no permissions.

The report follows [SQLite affinity rules](https://sqlite.org/datatype3.html#determination_of_column_affinity)
and uses `NONE` for the [non-coercing STRICT ANY case](https://sqlite.org/stricttables.html#the_any_datatype).
`untyped_column` and `strict_any` require explicit mapping. Composite foreign
keys retain component order. Omitted parent columns resolve against the
declared parent key. `ambiguous_relationship` flags unresolved targets,
multiple paths to one parent or overlapping child fields. Review
`trigger_review` and `referential_action_review` before enabling any writes.
`reserved_name` flags the case-insensitive `_nubbist_` prefix on sources,
columns, indexes or triggers. Managed initialization rejects these collisions.

Inspection neither executes trigger bodies nor evaluates view results.
It does not certify stored values, analyze indirect effects, install metadata
or admit documents. Full value codecs are deferred to Phase 1.8. See the
[identity review](docs/phase-1-identity-review.md) for the remaining gates.

## Comparing inspected schemas

`compareSchema(previous, current, approved, proposed)` in
`apps/server/src/comparison.ts` compares two complete inspection reports.
Supply server-owned bindings for one document, entity grant and operation
at a time. Each binding includes the stable field ID, source name, column
name and full storage mapping, including codec settings.

The result identifies added, removed and changed sources and columns,
removed field IDs and the review status of each proposed field. Names
match exactly. A rename appears as removal and addition. A new field ID
starts unapproved even when it points to an approved column. Reusing an
ID for another column, source or mapping requires fresh approval.

Only unchanged approved IDs appear in `retained`. Any change to a source
definition puts its existing bindings under review, including SQL-only
changes to constraints, indexes and triggers. Any schema change also
requires review of views because the inspector does not track their
dependencies. Missing and unsupported targets stay excluded.

This internal comparison reads no rows, changes no grants and stores no
baseline. It does not detect data-only changes or a replacement with an
identical definition. The owner screen still shows the import-time report.
Live authorization and relationship checks remain separate requirements.

## Managed document metadata protection

`apps/server/src/document.ts` exports the internal
`openManagedDocument(instanceDirectory, id, mode)` factory. It derives
the path from a canonical registry ID and requires an existing private
copy in `documents/`. The caller must control the instance directory and
keep the file under exclusive service management. Staged snapshots remain
read-only and separate. Owner activation reopens the installed copy through
this factory. The runtime directory reads only home metadata.

- Use `initialize` only for an ordinary import on a validated private copy.
  Initialization rejects pre-existing reserved objects, including a table
  that looks like Nubbist settings. It checks column names too. The first
  migration adds one STRICT table, `_nubbist_settings`, with one row storing
  the document ID and metadata format version 1. SQLite's `application_id`
  and `user_version` remain under business application control.
- The default `reopen` path also applies after an offline restore. It checks
  the settings definition, singleton row, expected document ID and supported
  version. Missing, mismatched or newer metadata stops the open. Recovery
  never initializes missing settings. Append future migrations in version
  order and update the metadata version in the same transaction.
- Every open disables extension loading and trusted schema, enables
  defensive mode and foreign keys, and installs a connection-wide SQLite
  authorizer. A denial check runs before setup and a second checks the
  actual settings table before commit. Failures close the connection and
  roll back pending changes. Only fixed setup SQL has maintenance privileges.
- Internal business code receives `query(sql, ...values)`,
  `write([{ sql, values }, ...])` and `close()`. Use one server-authored
  statement per entry with bound values. The adapter owns transaction
  control and rolls back an entire write batch on failure. Always close
  the connection in a `finally` block.

The policy checks [SQLite authorizer actions](https://sqlite.org/c3ref/set_authorizer.html)
during statement preparation, including indirect access through views,
triggers and foreign-key actions. Business access is limited to known
ordinary tables and views and a small set of built-in functions. It excludes
reserved objects, SQLite catalogs, virtual and shadow tables, schema changes,
PRAGMAs, attachment and user transaction commands. Some existing SQL may
therefore require review before use.

The managed interface is internal and must never accept client SQL.

## Internal document import and recovery

`importDocument(home, token, name, bytes, { instanceDirectory, maxBytes })`
in `apps/server/src/import.ts` takes the same standalone snapshot bytes
and optional size limit as staging. Supply the private directory containing
`home.sqlite`. Run one service per instance on a local filesystem supporting
hard links and file and directory synchronization.

1. Staging checks active ownership and validates a private copy. Inspection
   rejects reserved names, an empty source list or any `unsupported` source.
   Read-only tables, views and fields requiring mapping remain eligible for
   review. The original snapshot stays unchanged.
   A snapshot containing an `_nubbist_packages` table in any letter case
   returns HTTP 400 with `reserved_name`. Phase 1 rejects the entire upload
   before registration. It never evaluates manifests, approves digests or
   installs embedded assets.
2. The registry allocates a UUID. The importer installs a private copy under
   `.import-<id>/documents/<id>.sqlite`, initializes protected metadata and
   verifies a fresh managed open. It publishes the verified file exclusively
   at `documents/<id>.sqlite` using a hard link. Existing files are never
   replaced.
3. The administrative transaction rechecks the session and owner membership
   and commits the `pending_review` registration, report and `document.import`
   audit entry together. The importer then removes temporary files.

Success returns `{ ok: true, id, report }`. Failure returns
`{ ok: false, code }`. Either can include `cleanupPending: true` if cleanup
needs attention. Do not retry a successful import. A remaining hard link
can prevent a managed open until cleanup completes.

After binding its port, the server retries interrupted cleanup. It removes
an unregistered managed file only when the private copy and final path
identify the same file on the same device. Committed files survive recovery.
Unexpected workspace contents or a mismatch with a registered file require
operator inspection. The server logs a warning if cleanup remains incomplete.

Import grants no access. Business queries remain future work.

### Owner snapshot upload

With a file-backed home, send `POST /api/admin/documents` under the
[administration API](#administration-api) session, Origin and optional
`X-Nubbist-User` rules. Send one [standalone SQLite snapshot](#internal-sqlite-snapshot-staging)
as the raw body with `Content-Type: application/octet-stream` and no
`Content-Encoding`. Set `X-Nubbist-Document-Name` to the display name encoded
with JavaScript `encodeURIComponent`. The registry trims the name and rejects
empty names, dot segments, path separators and control characters. The
server generates the storage ID.

The server checks ownership before parsing, after receiving the body and
inside the registration transaction. The `createServer` option
`snapshotMaxBytes` defaults to 64 MiB per request. Fastify checks declared
length and counts incoming bytes even without a length. Each accepted body
is buffered in memory and import runs synchronously.

- **201** returns `{ "id": "…" }`. The registration is pending review.
  Fetch the report with `GET /api/admin/documents/:id/report`.
- **400** covers invalid names, malformed snapshots and incompatible schemas.
  **413** means `snapshot_too_large` and **415** means `unsupported_media_type`.
  Administration denials use 401, 403 or 409. An ID collision returns 409.
  Internal failures return 500. Errors contain a safe `error` code.
- Either outcome can include `"cleanupPending": true`. Inspect storage and
  follow the recovery instructions above. **A 201 is committed even with
  pending cleanup.** If the response is lost, check `GET /api/admin/documents`
  before retrying. Repeating an upload can create another registration.

## Document admission and isolation

Home migration 7 preserves registrations and inspection reports, allows
`pending_review` and `active`, and starts with no document grants. Each
grant references one document and exactly one existing user or group by
stable ID. A group with grants cannot be deleted (`409 group_has_grants`).

### Owner review

These routes use the session, Origin and optional account header checks
of the [administration API](#administration-api). Paths are relative to
`/api/admin`. Review the stored schema report before approving activation.

| Method and path | Behavior |
|---|---|
| `GET /documents` | List registrations by name and ID with state, registering user ID and registration time in milliseconds |
| `GET /documents/:id/report` | Read the import-time inspection report, or 404 if absent |
| `PATCH /documents/:id` | Send only `{"state":"active"}` to approve or `{"state":"pending_review"}` to suspend |
| `GET /documents/:id/grants` | List grants with `userId` and `groupId`, exactly one non-null |
| `PUT /documents/:id/grants/users/:userId` | Grant direct admission without a body |
| `PUT /documents/:id/grants/groups/:groupId` | Grant admission through current membership without a body |
| `DELETE` on either grant path | Revoke that grant without a body |

Activation requires an inspection report with supported sources and a
successful protected reopen under the expected document ID. A placeholder
or incomplete report returns 409 (`incomplete_registration`). A missing,
mismatched or inaccessible copy returns 409 (`document_unavailable`).
This is an owner review decision based on the saved report. The service
does not repeat snapshot inspection or detect every subsequent schema change.

Successful writes return 204. Repeating the same decision has no further
effect. Effective state changes and grant changes commit with
`document.activate`, `document.pending_review`, `document.grant` or
`document.revoke` audit records. The target is the document ID. For grants,
`member_id` identifies a user and `subject_group_id` identifies a group.
Suspension preserves grants. Review them before reactivation, which makes
them effective again.

### Signed-in directory

`GET /api/documents` lists only active documents admitted to the current
user directly or through a current group. `GET /api/documents/:id` applies
the same check. Both return only `id` and `name` per document. The
directory does not open files or expose paths, reports, grants or records.
Missing, pending and ungranted IDs give the same 404. Missing, expired,
revoked and inactive sessions receive 401. Membership and grant changes
apply on the next request. Any remaining grant still permits admission.

Owners need an explicit grant like everyone else. Admission conveys no
schema inspection, management, design or business data privileges. There
is no owner override. `apps/server/tests/admission.test.ts` exercises two
same-schema imports with distinct synthetic records, ID substitution,
migration, restart, revocations and audit rollback.

### Ordinary access decisions

The internal `allows` function in `apps/server/src/access.ts` evaluates
synthetic rules for one admitted user. The caller supplies complete current
group membership, the requested target and rules with conditions bound to
the current context. Rules must match the document ID and operation
exactly. Resources match by type and stable ID, with the entity-to-field
rules below. An empty document ID, resource
ID or operation denies access. A page `view` grant cannot authorize a
widget with the same ID or a read of the underlying entity.

The evaluator checks the target and subject before running any condition.
An authenticated-user rule applies to every admitted user on the matching
target. The synthetic caller supplies trusted operation names. The evaluator
does not validate persisted rules or resolve a page's dependencies.

| Applicable condition | Allow rule | Deny rule |
|---|---|---|
| True or unconditional | Grants | Blocks |
| False | No effect | No effect |
| NULL | No effect | Blocks |
| Evaluation failure | Blocks | Blocks |

At least one grant is required. Any block wins regardless of rule order.
For example, a Managers grant permits access when Employees has no rule.
An Employees denial blocks a member of both groups. Owners follow the same
ordinary rules.

The mixed-group test in `apps/server/tests/admission.test.ts` gives a
non-owner direct document admission. It reads current memberships from
a disposable home for each synthetic Courses page decision. Removing
Employees lifts the denial. Removing Managers then removes the only page
grant while the document remains accessible.

### Page rule input validation

The mixed-group fixture uses `decodePageRules` in
`apps/server/src/access.ts` before registering its rules. The decoder
accepts an in-memory array of unconditional page `view` rules like this one.

```json
[
  {
    "subject": { "type": "group", "id": "managers" },
    "resource": { "type": "page", "id": "courses" },
    "operation": "view",
    "effect": "allow"
  }
]
```

The server supplies the document ID and page definitions. Group and user
subjects require a nonblank ID. An `authenticated` subject takes no ID.
Effects are `allow` or `deny`. A malformed entry, unknown page, predicate
or extra property rejects the complete array with `invalid_page_rules`.
An empty array grants nothing.

For each proposal the decoder checks user IDs against home’s users
and group IDs against its groups. A missing or wrong-kind reference
rejects the entire proposal, including when it appears in a denial.
Renames preserve references. An inactive account still has a valid ID.
Runtime admission separately requires an active account and checks
current memberships on every request.

The decoder does not accept persisted rules or HTTP input. Mixed-resource
fixtures continue to supply trusted typed rules directly.

### Effective-access preview parity

The admission test previews three membership combinations for one
admitted user before changing any memberships. It calls `projectPages`
with the same fixture rules as the runtime server and compares the
selected page, widget and field IDs with each Fastify response. Separate
assertions check the complete JSON against expected content.

Removing the field grant leaves a visible grid with no readable fields.
Removing the page grant then leaves the sidebar empty while the document
remains accessible. Simulated memberships stay in the test.

### Test-only administrator preview

The same server-injected page fixture enables
`GET /api/admin/documents/:id/preview/:userId`. Normal startup registers
neither preview nor runtime metadata. The preview requires a live owner
session and uses the shared admin Origin checks. The target needs an
active account and current admission to the configured active document.
A missing or ineligible target or unavailable document returns 404 with
`preview_unavailable`. The target does not need a session.

Omit `pageId` to preview the target’s launch page. If no page qualifies,
the response is an empty object. Append `?pageId=details` to preview a
specific page, including an authorized unlisted page. Preview and runtime
use the same selection rules and current memberships. Blank or repeated
IDs return 400 with `invalid_query`. Denied, revoked and unknown pages
return 404 with `page_not_found` without falling back to the launch page.

A successful preview includes only IDs. Alongside the selected page,
widgets and fields, `links` lists permitted destination page IDs and
`actions` lists permitted navigation action IDs in runtime order. Losing
destination access removes both the link and the action leading there.
Losing only execution permission leaves the link visible.

The preview excludes labels, account details and record values. This
read-only fixture covers user and group grants. It does not execute
actions, simulate row-specific conditions or provide an administrator UI.

### Test-only runtime page metadata

Normal startup leaves `GET /api/documents/:id/runtime` unregistered.
A disposable server can receive `{ pages }` as the fifth argument of
`createServer`. This server-supplied fixture defines one document ID,
page entries, rules and an optional default page ID. Requests cannot
supply definitions, identity or memberships.

The route requires a live session (401 otherwise) and current admission
to the configured active document (404 otherwise). It reads memberships
from home on each request. The no-store JSON response contains the
filtered `sidebar` and, when available, the launch page under `requested`
with permitted navigation links. Admission alone yields `{"sidebar":[]}`
on launch.

Append `?pageId=details` to request a specific page by stable ID.
An authorized unlisted page opens without joining the sidebar. Denied
and unknown IDs both return 404 with `page_not_found` and no metadata.
Blank or repeated page IDs return 400 with `invalid_query`. Only omitting
`pageId` selects the launch page.

When the fixture supplies `pages.actions`, the selected page includes
`requested.actions` in configured order. Each navigation action requires
`view` on its registered source page, `execute` on the action and `view`
on an existing destination. An authorized unlisted destination qualifies.
The response includes only display fields and `destinationId`. Losing
either grant on the action or destination removes the summary on the
next request. The route never executes actions.

When the fixture supplies `pages.widgets`, each widget has a unique ID
and a registered page ID. The selected page includes `requested.widgets`
with permitted display summaries in fixture order. An empty array means
no widgets are visible on that page. Sidebar entries and links contain
no widget summaries.

A fixture widget can bind to one entity and an ordered list of fields.
Registration rejects blank entity or field IDs and repeated field IDs
within a binding. Multiple widgets can use the same field. Different
entities can also use the same field ID.

Only visible widgets with a binding return a `fields` array. The server
checks each configured field against that entity’s current read rules.
A grant on another entity cannot expose a field with the same ID.
When no bound fields are readable the widget retains an empty array.
The response contains only display summaries. Binding details, internal
configuration, record values and write operations remain excluded.

### Listed and unlisted pages

For an admitted user, `projectPages` in `apps/server/src/access.ts`
checks synthetic page definitions with the same `view` rules on each
request. The sidebar contains only permitted listed pages in the supplied
order. A direct request can also open a permitted unlisted page. Denied
and unknown IDs both return no requested page.

The selected page can declare navigation links by stable page ID. The
server fixture resolves these in authored order against permitted pages
in the same document, including unlisted pages. Unknown and denied
destinations are omitted. Each link contains only the destination ID
and title. Links never expand recursively or appear in sidebar entries.
A membership change takes effect on the next projection. A link grants
no action or record access.

When no page ID is requested, document launch selects the configured
default if it appears in the filtered sidebar. Otherwise it selects the
first sidebar entry. An empty sidebar leaves the launch page unset.
Explicit requests never fall back, so an authorized unlisted bookmark
still opens and a denied bookmark stays unresolved.

The synthetic sidebar accepts standalone pages and one level of groups.
It preserves the configured order within and between groups. A group
appears with its ID and title only when at least one permitted listed
page remains. Opening an unlisted bookmark cannot reveal an otherwise
empty group. Launch selection follows page order across group boundaries.

Before the test server becomes ready, `registerTestPages` checks that
page IDs are nonblank and unique across standalone and grouped pages,
including unlisted pages. Widget and action IDs must be nonblank and
unique within their own kind. Every source page must exist. A sidebar
group alone cannot serve as a source. Missing navigation destinations
remain valid fixture inputs and are omitted from responses.

The server checks current membership on each request. Collapsible
controls and the browser empty state remain outside this fixture.

### Page-bound widget and action access

For an admitted user, `allowsPageResource` in `apps/server/src/access.ts`
resolves the registered page using the document’s separate synthetic
widget and action registries. The server chooses the resource kind.
A missing registration or a supplied page ID that differs from the
registered page fails the check.

Every request requires current page `view` permission, including direct
requests that omit the page ID. Widgets also require widget `view`.
Actions require action `execute`, even when a visible widget shares the
same ID.

For a synthetic page, `projectWidgetMetadata` checks each widget against
its registered page before reading display fields. It returns authorized
IDs, titles, icons and descriptions in page order. Internal configuration
stays out of the result. Losing either grant removes the entry on the
next projection.

The test-only runtime route uses this projection for launch and direct
page requests. Browser cache invalidation and command execution remain
outside the fixture. Record and field permissions remain separate.

### Shared field metadata

For an admitted user, `projectFieldMetadata` checks the same document,
entity, field ID and `read` operation as `projectRow`. An entity grant
covers only its approved field IDs. A direct field grant covers that
field alone. A matching denial blocks either grant. An update grant
cannot reveal read metadata.

The synthetic projection reads titles, icons and descriptions only after
authorization. It omits internal column names and recomputes the visible
fields with current memberships on each call. The caller supplies rules
bound to the evaluation context. The fixture does not derive shared
permissions from row samples or update browser caches.

The Fastify remapping test in `apps/server/tests/admission.test.ts`
uses one imported inspection report and one synthetic entity read grant.
The test supplies only the field IDs retained by `compareSchema`. Moving
the label from `title` to `private_notes` keeps its ID but removes its
summary. The unchanged number field remains visible. The label returns
when the test supplies an explicitly approved baseline for the new
mapping. Each case restarts the fixture server. The route does not
persist approvals or monitor schema changes.

### SQLite duration predicate parity

`apps/server/tests/duration-policy.test.ts` compares a parameterized SQLite
threshold with the shared duration codec, `preparePolicy` and `allows`.
The fixture uses both an ordinary untyped column and STRICT ANY to preserve
mixed storage classes. SQLite evaluates `minutes > 480` as true for the
text `N/A`. The test checks the storage class and range before comparison.

- Only INTEGER minutes convertible to safe integer seconds are valid numbers.
  The codec supports signed durations. The training table separately
  requires positive minutes.
- NULL produces an unknown comparison. It cannot grant access or clear a
  relevant denial. Invalid storage blocks the decision even under negation
  or a Boolean OR with a true branch.

This is a fixed test query with bound limits and threshold. Production
SQL translation and live record authorization remain deferred.

### SQLite nullable identity parity

`apps/server/tests/identity-policy.test.ts` compares a fixed parameterized
SQLite query with the server evaluator on synthetic integer relationship
keys. SQLite compares INTEGER values directly. The interpreter compares
canonical decimal strings from the int64 codec so adjacent large keys
remain distinct.

- `record.assignee_id !== null && record.assignee_id === user.id` requires
  a non-NULL assignee. Two NULLs cannot establish an assignment.
- `ISNULL(record.assignee_id)` and `record.assignee_id === null` can
  explicitly grant access to unassigned rows. Neither requires a user key.
- An omitted dependency is unavailable. Invalid storage on either side
  blocks decisions that depend on the comparison, including an otherwise
  granted request with a conditional denial.

The test covers predicate and decision semantics only. It adds no live
identity mapping, preview UI or SQL compiler.

### Approved fields on entity grants

An entity decision checks the operation on the entity alone. For a field
decision, use the same resource shape for the request and a direct field
rule, for example `{ type: 'field', entityId: 'courses', id: 'title-id' }`.

- A direct grant covers only that field on the named entity. It grants no
  access to the entity as a whole, sibling fields or a hidden primary key.
- An entity grant covers the field only if its own `approvedFieldIds`
  includes the field ID. Missing or empty approval lists expose no fields.
- Both kinds of rule must match the subject and row condition. A matching
  entity denial blocks every field. A field denial blocks just that field,
  even when an entity grant includes it. Rule order has no effect.

The synthetic caller supplies the IDs retained by `compareSchema` for
each grant and operation using the current bindings. For example, changing
a binding from `courses.title` to `courses.notes` removes its approval even
when the field ID stays the same. Approval for reading a field cannot be
reused to update it.

The synthetic caller must refresh these lists and supply current direct
field bindings. The evaluator does not load saved approvals, project
live records or issue opaque row handles.

### Authorized row projection

`projectRow` in `apps/server/src/access.ts` takes a synthetic row with
trusted readers keyed by stable field ID. It checks the `read` operation
for each distinct requested field before calling its reader. The caller
must bind the row conditions and readers to the same current row.

A title-only grant can return `{"title-id":{"state":"valid","value":"Safety"}}`
without reading the primary key or notes. Unknown, unrequested and denied
fields are omitted. An authorized NULL returns `{"state":"null"}`.
Invalid and failed cells expose their state without diagnostic details.
If no requested field is visible, the function returns `undefined` so
the caller can omit the entire row.

This helper covers scalar values only. Live SQL, paging, row handles and
the existing test-only course endpoint remain separate.

### Department manager isolation

The synthetic manager fixture in `apps/server/tests/document.test.ts`
uses the training schema and two protected connections to the same
disposable document. It assumes admission and approval to read course IDs
and titles and sort by start date. A parameterized query checks `department_managers` by
stable user ID and course department on every list and direct key read.

The query filters before counting and limiting results. A hidden course
and a missing course both return no rows. Adding a hidden course leaves
the visible page and count unchanged. After the second connection commits
an assignment removal, the open reader loses that department on its next
query while retaining any other assignments.

The shared filter fixture assumes permission to read department IDs and
names and employee IDs and full names. Choices include only currently
assigned departments. One selected ID narrows both courses and employees.
A hidden, unknown or revoked selection yields two empty lists. Clearing
the selection with NULL restores only currently authorized rows. Employee
private notes stay outside the query. These are separate protected reads,
so each checks assignments when it runs.

Title search binds a literal substring and escapes SQL wildcard characters.
The tests cover ASCII case-insensitive matches with SQLite `LIKE`. Unicode
case folding remains unverified. Courses sort by canonical start date in
either direction, then ascending course ID to keep tied dates stable.
Hidden matches cannot occupy a page slot or affect the visible match count.
The same search reflects revoked assignments on the next query.

The roster fixture resolves employee labels in one query per course.
It assumes permission to read employee IDs and full names. Both the
course and the employee must belong to assigned departments. Equal
names remain distinct by ID. The result contains only ID and label.
A hidden course, a missing course and an empty visible roster each
return no labels. The next read rechecks both assignments.

The aggregate test grants access to an enrolment only when the manager
is assigned to both the course and employee departments. It returns only
course ID, visible participant count and total minutes. A course with
only hidden enrolments looks empty, with count zero and a NULL total.
Removing the Support assignment removes its course and reduces First aid
from 525 to 510 minutes on the next read. Employee names and private notes
stay outside the projection.

The formula tests supply the shared interpreter with complete, small
authorized sets on each evaluation. The provider reuses the employee and
roster restrictions before decoding keys and durations. Hidden enrolments
cannot change counts, totals or existence checks, even when a hidden
duration contains invalid text. Private notes are absent from the binding
schema, so a formula cannot select or filter on them in any branch.

Visible durations in this fixture use valid integer minutes. Permissions
are synthetic. This test provider evaluates aggregates in memory and
does not implement production SQL translation.
For a pending reply, the fixture buffers a one-row page and yields so
the second connection can commit a revocation. It repeats the protected
query and hands the page to a test callback synchronously only if the
entire result still matches. This catches a changed count even when the
first course stays visible. A fresh request sees the remaining scope.

This costs a second query and can also suppress a page after an ordinary
data change. The tests cover assignment changes in one server process.

A separate save test assumes an explicit test-only grant to edit course
titles. It drafts two changes and yields before the protected transaction.
Each update checks the current department assignment in SQL. The managed
writer's optional `requireOne` flag aborts the transaction if a statement
changes zero or multiple rows. If assignment removal commits first, the
second update matches nothing and SQLite rolls back the first edit too.
If the save commits first, both titles persist and subsequent reads
exclude the revoked department.

The roster save fixture separately grants title and enrolment minute
edits. It updates the title and two enrolments in one transaction. Each
child key must belong to the submitted course and pass the same course
and employee assignment checks as the roster query. If the second child
belongs to another visible course or its employee is no longer in scope,
the title and first child edit both roll back. Tests compare stored rows
through the second protected connection.

When the two-enrolment draft opens, the fixture retains the authorized
title and stored minutes in memory. Each update checks its original value
inside the transaction. An intervening title change, minutes change or
child deletion rejects the save and preserves the other writer’s commit.

The title update also checks the course’s current authorized roster for
employee IDs outside the two captured in the draft. A new visible member
rejects the save and keeps the new enrolment intact. A hidden employee or
an addition to another course leaves the save unaffected. This check is
specific to the two-row fixture. Restoring an original value can go
undetected. Client version tokens and conflict resolution remain untested.

These orderings rely on synchronous transactions in a single event loop.
The tests do not cover worker concurrency, network delivery, streaming
exports or the full §9 save path. Production record routes remain disabled.

### Test-only read-only course query

Normal startup leaves the record query route unregistered. A disposable
file-backed server can receive `{ courseGrant }` as the fifth argument of
`createServer`. The provider returns one `{ userId, documentId }` pair or `undefined`.
Only the test harness supplies this function. Grants are never persisted.

The test route accepts same-origin `POST /api/documents/:id/query` with
`{"entity":"courses","limit":25}`. Each request requires a live session,
active document admission and the matching course grant. Owners follow
the same rules. Missing grants and unknown documents return the same 404.
Protected reopen verifies the document ID and the exact synthetic table
definition in `apps/server/src/courses.ts`. Schema mismatches fail closed.

The grant covers all rows of that fixture and only the integer key and
title. A fixed SELECT omits private notes. Titles use cell states without
diagnostic details. Page sizes range from 1 to 100. Pass the returned
`next` key as `after` to continue in ascending ID order. Signed 64-bit
IDs travel as decimal strings in an ordered tuple of typed key components.
Only a first page containing the entire result has `complete: true`.

The contracts live in `@nubbist/contracts/query`. This test covers one
source. General source binding, row policies and production rule management
remain separate work.

## Internal value compatibility reports

`scanCompatibility` in `apps/server/src/compatibility.ts` checks one field
of a synthetic projection against its selected codec. The caller supplies
the permitted column definition, mapping name, display formatter, cells and
access decisions. These inputs are internal to the server. No HTTP route,
managed document query or activation decision uses this helper.

- Field read and count permissions must both be explicit. Otherwise the
  function returns no report and never opens the input. It skips unreadable
  cells before accessing their stored values.
- The report lists the column name, declared type, affinity, nullability,
  mapping and separate valid, NULL, invalid and processing error counts.
  The positive integer limit counts readable cells. A partial input or
  another readable cell beyond the limit sets `partial`. Interpret counts
  only within the scanned portion of the authorized projection.
- Up to five cells with example permission can show their state and valid
  formatted value. Additional diagnostic permission allows storage class,
  stored preview and failure codes. Text previews are limited to 80 UTF-16
  units, binary previews to byte length. Exception messages stay private.

The caller must bound the input work and supply current permission
decisions. A clean report grants no access and never replaces write
validation. Live scans require source authorization beyond admission.

## Shared numeric storage codecs

`@nubbist/contracts/codecs` converts non-NULL SQLite values to semantic
values and back. The SQLite adapter reads INTEGER as `bigint`, which keeps
it distinguishable from REAL even when both represent a whole number.
The field mapping selects the codec. A column declaration alone cannot
determine its meaning.

| Codec | SQLite storage | Semantic value |
|---|---|---|
| `int64` | Signed 64-bit integer | Canonical decimal string for lossless JSON, including `"-9223372036854775808"` |
| `booleanInteger` | 0 or 1 | `false` or `true` |
| `durationMinutes` | Whole minutes | Safe integer seconds divisible by 60 |
| `durationSeconds` | Whole seconds | Safe integer seconds |
| `real` | REAL | Approximate number, including a fraction for approximate percentages |
| `scaledInteger({ scale, unit })` | Signed 64-bit INTEGER | Exact decimal string paired with the declared unit |

The `real` codec accepts finite numbers within the SQLite adapter’s safe
binding range and normalizes signed zero. It rejects INTEGER storage and
unsafe whole numbers. The synthetic **Sample** field uses this codec in
connection-local TEMP storage. Its existing two-place limit and regional
input rules still apply. An edit keeps the locale it opened with.

For exact amounts, declare a nonblank unit and a scale from 0 to 100.
Scale counts decimal places in that unit. The upper bound limits padding
and matches the fraction digit range of the supported number formatter.
The codec uses decimal digits and `bigint` throughout.

```ts
import { scaledInteger } from '@nubbist/contracts/codecs'

const euros = scaledInteger({ scale: 2, unit: 'EUR' })
euros.decode(-1n) // { amount: "-0.01", unit: "EUR" }
euros.encode({ amount: "12.5", unit: "EUR" }) // 1250n

const rate = scaledInteger({ scale: 4, unit: 'fraction' })
rate.decode(1250n) // { amount: "0.1250", unit: "fraction" } represents 12.5%
```

Decoding always supplies the declared number of decimal places. Encoding
pads a shorter fraction and rejects excess digits, unit mismatches,
localized separators, exponent notation and signed 64-bit overflow.
Keep exact amounts as strings through JSON. The decimal string represents
the semantic value while SQLite stores the scaled integer.

The duration codecs handle signed quantities. Field constraints still
apply. The training fixture requires positive whole minutes and uses
`durationMinutes` for reads, edits and expected values. For example, 510
stored minutes decode to 30,600 seconds. Writing 33,300 seconds stores 555
minutes. Writing 33,301 seconds fails without rounding.

- Call `decodeCell(codec, stored)` only for an authorized, projected cell.
  It returns `valid`, `null`, `invalid` for incompatible storage or values,
  or `error` for overflow or processing failure. Diagnostics omit raw data.
  Omit inaccessible fields and their states entirely.
- Call `encodeField(codec, changes, field, nullable)` on authorized changes.
  Skip a column if the result is `undefined` so inserts retain SQLite
  defaults and updates leave existing values alone. An explicit `null`
  requires a nullable field. Explicit `undefined` and invalid edits throw
  `ConversionError`. Zero and false are ordinary values.

These helpers perform conversion only. The synthetic training protocol
still expects valid durations. Production document queries and widget
rendering of mixed cell states remain separate work.

## Dates, clock times and instants

The temporal mappings in `@nubbist/contracts/codecs` check Gregorian dates
from year 0001 through 9999 and use whole seconds for clock times.

| Codec | SQLite storage | Semantic example |
|---|---|---|
| `dateOnly` | ISO TEXT | `2028-02-29` |
| `timeOnly` | 24-hour TEXT | `23:59:59` |
| `utcInstant` | UTC TEXT with a required Z | `1969-12-31T23:59:59Z` |
| `unixSeconds` | INTEGER seconds since the Unix epoch | `-1` decodes to `1969-12-31T23:59:59Z` |

Invalid days, 24-hour rollover and leap seconds fail validation. Both
instant codecs require UTC semantic values. They reject local timestamps,
numeric offsets and fractional seconds. Select the storage mapping explicitly.

Training Table and Card use the SDK’s `formatDateOnly` for course dates.
The same calendar day appears in every time zone. The SDK also exposes
`dateInput` and `parseDateOnly` for numeric input. For example, 27 December
2026 uses `12/27/2026` in en-US and `27/12/2026` in it-IT. Pass the locale
from the start of the edit. Invalid input returns `undefined` without
trying another region. Training dates remain read-only.

## Text, codes, JSON and binary storage

Use these mappings from `@nubbist/contracts/codecs` only after checking
field access. The codec handles representation. The caller still enforces
business rules and permissions.

- `text` preserves empty strings, whitespace, line breaks, leading zeros
  and Unicode without normalization. It rejects unpaired surrogates that
  cannot round-trip through UTF-8. Validate URL and email meaning separately.
- `booleanText({ true: 'Sì', false: 'No' })` requires two distinct tokens
  and matches them exactly. An empty token is allowed. SQL NULL stays NULL.
- `codeCodec('text', ['001', '002'])` restricts a choice to its declared
  codes. `codeCodec('integer')` converts a reference component using the
  signed 64-bit mapping. Both return `{ type, value }` with a string value.
  The type distinguishes INTEGER 1 from TEXT "1". Labels remain separate.
  Composite key ordering and target eligibility belong to the caller.
- `jsonText` validates JSON syntax and keeps the original text, including
  large numbers and whitespace. The JSON literal `null` is a valid string
  value distinct from SQL NULL. Use `text` for unrestricted content.
- `binary` returns only `{ byteLength }` for a BLOB. Authorize even this
  metadata before disclosure. Leave the field omitted on writes.
  `encodeField` rejects explicit changes, including NULL, with `read_only`.

## Organizational structure and Tree Table

Choose **Organizational structure** in the header. The first two branch
levels open automatically. Click the triangle next to **Genova**, or focus
its name and press Right to expand or Left to collapse. Enter and Space
toggle the branch. Select **Centrale** to see its unit Card.

**Expand all** and **Collapse all** work locally. Collapsing a branch
that hides the selection clears the Card. **Flat** shows all units.
Returning to **Tree** opens the selected unit’s ancestors. In either
mode, double-click **Staff** or press Enter in its cell to edit a
non-negative whole number. Paste opens the same editor. Save refreshes
the selected Card after commit. Escape cancels. Changing language keeps
the draft. Switching examples disposes the frames and resets local state.

### Phase 0.7 findings

- `org.nubbist.tree-table` composes the public experimental
  `@nubbist/table` workspace. Both widgets supply visible rows with stable
  keys, column titles and widths, and a cell callback. The library handles
  Glide rendering, selection, resizing, keyboard and clipboard events,
  dialog lifecycle and focus restoration. Tree Table supplies indentation,
  branch actions, hierarchy traversal and the staff editor. Training
  supplies its duration plugin and styling rules.
- The shared source is 270 TSX lines and 93 CSS lines. Table adds 127 TSX
  lines. Tree Table adds 297 TypeScript/TSX lines and 40 CSS lines. Counts
  include whitespace and exclude tests, configuration and common SDK code.
  Each iframe loads its own bundled React 18 and Glide runtime.
- Protocol v0 adds `queryUnits()`, a bounded `{ rows, complete }` reply and
  `updateStaff({ key, expectedStaff, staff })`. The existing selection
  link and `queryRecord` support a typed unit projection. The host checks
  the query and write capabilities per instance. The Card performs its
  own scoped lookup on selection and confirmed updates.
- Fastify seeds the separate `.nubbist/units.sqlite` from
  [the units fixture](examples/units/fixture.sql). The list query checks
  for a 101st row and withholds partial data. Tree Table rejects incomplete
  results, duplicate keys, missing parents and cycles. It orders siblings
  by input order and traverses each root depth first. The server validates
  staff and checks its previous value inside a transaction. Parent changes
  are rejected.
- This example assumes a fully visible fixture. It has no production
  hierarchy permissions, paging or lazy loading. The limit message points
  to standard Table. The training Table has no units view in this prototype.
  The public library is consumed as workspace source and is unpublished.

Production bundle sizes from Vite in decimal kB, with gzip sizes in parentheses.

| Widget | JavaScript | CSS |
| --- | ---: | ---: |
| Table | 423.07 (136.82) | 9.38 (2.44) |
| Tree Table | 425.79 (137.94) | 9.90 (2.55) |
| Card | 97.44 (28.03) | 0.40 (0.29) |

## Linked Safety Card

Select a row in **Safety**. **Course details** shows its title, start date,
employee, sample number and committed training duration. Escape in the grid clears the
selection. The Technical Table has its own selection. On wide screens
Safety and the Card start at eight and four columns of a 12-column CSS
grid, with Technical below. Drag the divider over either frame or Tab to
it and use Left, Right, Home or End. Safety takes five to nine columns.
Below 56rem the divider hides and the widgets stack. Frames, selections
and drafts stay mounted. Reloading resets the split.

### Localized sample numbers

In the first two rows, double-click **Sample** or focus the cell and
press Enter. Type or paste `-12,345.67` in English or `-12.345,67` in
Italian. Both send the number `-12345.67`. Switch language mid-edit to
change the labels while retaining the original parsing locale. Save to
redisplay in the current locale in the grid and linked Safety Card.

The SDK accepts up to twelve whole digits and two fractional digits,
including negative values and zero. Use ungrouped digits or groups of
three. For a single grouping mark, include the decimal part to resolve
ambiguity, for example `1,234.00` instead of `1,234` in English.
Staff uses the shared integer mode and remains non-negative. This small
number example uses JS numbers and SQLite REAL with bounded precision.

Protocol v0 adds `updateSample` with a key, expected value and new value.
Fastify checks the same editable enrolments and updates a connection-local
SQLite TEMP table. Values survive page reloads and reset when the service
restarts. The training schema is unchanged.

### Phase 0.6 findings

- The host binds Safety's `selectedRecord` output to the Card's `record`
  input. Protocol v0 carries a nullable key and an input revision. A late
  Card receives the current selection. Clearing or disposing of the source
  clears the Card. Each example has one fixed link.
- The SDK adds an optional `onRecord` callback to `initialize`,
  `queryRecord(key, receive)` for the current input and `select(null)`.
  The host checks the key and revision, cancels superseded reads and
  ignores late results. The SDK drops callbacks for obsolete inputs.
- The Card requests its own read-only projection. Fastify validates the
  key on `GET /api/fixtures/safety/:key` and independently restricts the
  enrolment to the Safety department and fixture employee. Missing and
  out-of-scope keys both return 404. The fixture has no user identities.
- A confirmed save to the selected Safety enrolment triggers a fresh
  lookup through the same input with a new revision. Unchanged selections,
  language changes, cancelled edits and failed saves issue no extra read.
  Changes from other sessions are not pushed. Reselect after clearing
  or reload to retry a failed lookup.
- The Card uses plain DOM and the field plugin's existing `render()`
  and cleanup callbacks. The Table, Card and editor share the eight-hour
  rule in `@nubbist/contracts/training`. The Card bundles neither React
  nor Glide. Its production JS is 95.44 kB (27.51 kB gzipped).

## Glide grid and training duration prototype

Select a cell and use the arrow keys to navigate. Click a row number to
select the record or drag a column header edge to resize it. Double-click
an editable duration or press Enter on it. Type or paste `08:30`, then
press Enter or **Save**. Reopen the cell or reload the page to check the
stored value. Escape and **Cancel** discard the draft. Saving and cancelling return focus to the cell. Copy a focused cell
using the keyboard. Paste into a focused cell or its editor, then confirm
the proposed value. Copy and paste use browser events without granting
programmatic clipboard access.

| Display and plain text | SDK seconds | SQLite minutes |
| --- | ---: | ---: |
| `08:30` | 30600 | 510 |
| `09:15` | 33300 | 555 |
| `27:30` | 99000 | 1650 |

The field accepts positive elapsed times in whole minutes. It has ±15 minute
buttons and 4, 6, 8 and 10 hour presets. Durations above eight hours have an
amber row, bold value and an excess indicator in the editor. Switching between
English and Italian keeps the selection and draft. Course titles and employee
names are fixture data.

Development and compiled startup use the same ignored synthetic database
at `.nubbist/training.sqlite`. It is seeded once from the unchanged training
schema. Use only synthetic data. Playwright starts a separate in-memory
fixture. Vitest also checks reopening temporary SQLite files.

### Permissions and save path

- Each Table instance gets one bounded projection for a department and one
  employee. The first two enrolments in each table allow edits. The last
  shows a lock. Its duration can still be copied.
  These local demo routes remain unauthenticated.
- The host binds the group and checks the editable keys. Fastify independently
  checks the allowlist, department, employee and expected stored minutes.
  A duration edit changes only `enrolments.minutes` in a transaction.
- Protocol v0 supports one outstanding save per frame. A stale value or an
  unconfirmed save leaves the draft visible. Reload to check the stored value
  before retrying. Comparing the previous duration cannot detect a change
  followed by a return to the original value.

### Plugin loading and isolation

`packages/contracts` validates messages with Zod. The React-independent SDK
in `packages/widget-sdk` exposes the widget channel and a small DOM field
contract for non-null values. Each scripts-only iframe uses a dedicated
MessageChannel after the host verifies its window, opaque origin, protocol
version and random session ID.

Fastify trusts the local Table, Tree Table, Card and Training duration build directories.
It serves the assets by revision. The host checks the fixed manifest and
allows only matching script and stylesheet hashes in the sandbox CSP.
The independent `index.js` runs once as an inline ES module in each training widget
iframe. All duration cells in a frame share it. The field has the privileges of its
containing widget and no separate channel. A missing or CSP-blocked module leaves the Table
selectable and marks the duration unavailable in the Card. There is no installation
or administrative approval system.

`npm run dev` builds all four plugins once. After editing a plugin, rebuild it
and reload the page. These commands also work with the compiled server
running. Rebuild all consumers after changing their shared SDK or contracts.

- `npm run build:field` builds `widgets/field/training-duration`.
- `npm run build:widget` builds `widgets/application/table`.
- `npm run build:tree` builds `widgets/application/tree-table` independently.
  Reload and choose **Organizational structure** to load it without rebuilding
  Core. After changes to `packages/table`, rebuild both grid widgets.
- `npm run build:card` builds `widgets/application/card`.

### Phase 0.5b findings

Glide Data Grid 6.0.3 runs in the existing scripts-only sandbox with the
same hash-based CSP. Its peer requirements keep React 18 in the Table
bundle while the host uses React 19. The Table uses Glide's Canvas text
renderer with the field's `format()`, then opens the existing DOM editor
in a native dialog. It handles single-cell clipboard events directly.
Neither the SDK nor the field interface needed changes. The asset manifest
and bundle allow a null field when the build is missing.

The production Table build grew from 95.91 to 419.70 kB of JavaScript
(27.73 to 136.10 kB gzipped) and from 1.94 to 9.38 kB of CSS
(0.84 to 2.44 kB gzipped). These are Vite file sizes, excluding the
separate field module and host. Each iframe runs its own copy.

To repeat the local headless Chromium measurements after a build, run

```sh
npm run test:e2e -- tests/grid.spec.ts -g virtualizes --repeat-each=3 --workers=1
```

Playwright substitutes 1,000 synthetic read-only records in one frame,
leaving the other Table on its normal fixture. These historical figures
precede the addition of the Card. Protocol v0 accepts up to
1,000 records. The SQLite route retains its ten-record limit. The grid
virtualizes rendering while each frame holds its complete response.

- Navigation to the first Canvas course text draw took 393–450 ms across
  three runs (median 394 ms). This includes shell and iframe startup.
- Scrolling from top to bottom in 60 steps gave median and 95th percentile
  animation frame intervals of 17 ms in each run. These intervals measure
  callback timing, not GPU presentation. The last course was drawn, five
  accessibility rows remained including the header, and the selected
  record stayed selected after scrolling back.
- Chromium reported 18.0–21.1 MiB of used page JS heap before scrolling
  and 17.3–20.5 MiB afterward. Garbage collection was uncontrolled.
  These samples exclude native Canvas and GPU memory.

Timings are observations on one machine. CI checks rendering and selection
without a speed threshold. Screen reader behavior still needs manual review.

## Restricted expressions

`@nubbist/expressions` is a standalone interpreter shared by Node and
Chromium. Widgets still use their existing behavior. Prepare a formula
against a trusted schema, then supply a fresh context for each evaluation.

```ts
import { prepare } from '@nubbist/expressions'

const overLimit = prepare('record.durationSeconds > DURATION(8, 0, 0)', {
  variables: { record: { durationSeconds: 'number' } },
})
overLimit({ values: { record: { durationSeconds: 30600 } } }) // true
```

[Training examples](packages/expressions/tests/examples.ts) include the
schema, a synthetic provider, expected values and error codes.

### Language and values

- Use numbers, quoted strings, `true`, `false`, `null`, parentheses,
  `+ - * / %`, unary signs, `=== !== < <= > >=`, `! && ||`, `?:`, `??`
  and declared field access with `.` or `?.`. Group `??` explicitly when
  mixing it with Boolean operators. Text supports concatenation and
  ordinal comparison.
  Numeric conversion is explicit at the caller boundary. Non-NULL operand
  types must agree, including alternatives in conditionals and fallbacks.
- Declare only the needed roots among `record`, `draft`, `newRecord`,
  `user` and `value`. A field can declare one related row with `one`
  or a complete child collection with `many`. Only scalar results escape.
- Names stay invariant in English and Italian. `ISNULL(x)` recognizes NULL.
  `ISBLANK(x)` also accepts exactly empty text. `NULLIF(x,y)` returns NULL
  when the arguments are strictly equal and otherwise returns `x`. For
  example, `NULLIF(record.notes, "")` preserves spaces and converts empty
  text to NULL. Both arguments must have compatible types. Both are
  evaluated, so `NULLIF(null, record.error)` still reports a calculation failure.
- `DURATION(h,m,s)` accepts non-negative whole components, minutes and
  seconds below 60 and hours beyond 24.
  `TOTALHOURS(s)` and `TOTALMINUTES(s)` convert whole seconds.
  `ROUND(x,scale)` rounds the canonical decimal spelling to 0–12 places
  with ties away from zero. Arithmetic uses binary floating point. Unsafe
  magnitudes, literals that lose significant digits, non-finite results
  and division or remainder by zero fail. Exact financial arithmetic is deferred.
- NULL equals only NULL. Arithmetic, concatenation, ordered comparisons,
  negation and ordinary scalar functions propagate NULL. False decides
  AND and true decides OR, even with NULL on the other side. Otherwise
  a NULL operand yields NULL. A NULL condition evaluates neither branch.
  `??` evaluates its fallback only for NULL. Only true passes a check.
- `ExpressionError.code` distinguishes malformed syntax, undeclared bindings,
  incompatible types, missing inputs, invalid stored values, calculation
  failures, ambiguous matches and limits. Omit inaccessible fields from
  the schema. Missing own data properties fail as `unavailable`. Incorrect
  runtime types fail as `invalid`. The exported `failed` symbol represents
  a failed calculation. Optional chaining and fallback cannot mask these errors.

### Value-state checks

Use `ISVALID(record.durationSeconds) ? record.durationSeconds / 3600 : null`
to calculate hours only for a valid duration. The interpreter checks both
branches when binding and evaluates only the selected branch.

| Input | `ISVALID` | `ISINVALID` | `ISERROR` |
|---|---|---|---|
| Valid value, including zero, false or empty text | true | false | false |
| NULL | false | false | false |
| Incompatible input field | false | true | false |
| Failed calculation or ambiguous lookup | false | false | true |

Use `ISNULL` for genuine NULL. An incompatible field and arithmetic using
that field have different states. For example, if a numeric field contains
text, `ISINVALID(record.durationSeconds)` and
`ISERROR(record.durationSeconds / 60)` both return true.

These checks propagate binding errors, unavailable inputs and resource
limits. They apply to the synthetic interpreter only. Access policies must
exclude fallback functions.

### Restricted policy expressions

Use `preparePolicy(source, schema)` for synthetic row predicates. Ordinary
`prepare` retains the full formula language. The policy evaluator returns
true, false or NULL and throws on invalid dependencies. It cannot grant
access. Live membership resolution, server enforcement and SQL translation
remain separate work.

```ts
import { preparePolicy } from '@nubbist/expressions'

const assigned = preparePolicy(
  'record.assignee_id !== null && record.assignee_id === user.id',
  { variables: { record: { assignee_id: 'number' }, user: { id: 'number' } } },
)
assigned({ values: { record: { assignee_id: 11 }, user: { id: 11 } } }) // true
```

- Bind a Boolean predicate using direct scalar fields of `record` and
  `user`, literals, comparisons, `ISNULL(field)`, `INGROUP("id")`, `!`, `&&` and `||`.
  Comparisons take fields or literals. Two fields support only `===`,
  guarded by `field !== null &&` on either operand as shown above.
  The schema currently has no key or nullability metadata.
- Every referenced input is checked before Boolean short-circuiting.
  A missing, invalid or failed value raises an error even in a skipped
  branch. NULL remains a genuine value. The caller must handle unknown
  results separately for grants and denials.
- Binding rejects other operations even in inactive branches, including
  draft access, lookups, aggregates, fallback handlers and capability calls.

#### Page predicate scope

For a page `view` condition, the trusted caller must choose page scope
when binding. Omitting the third argument preserves row scope.

```ts
const canView = preparePolicy('user.id === "alice" && INGROUP("g1")', {
  variables: { user: { id: 'string' } },
  approvedGroupIds: new Set(['g1']),
}, 'page')
canView({ values: { user: { id: 'alice' } }, memberships: { g1: true } })
```

Page predicates can use declared identity fields and approved group checks
before any widget or row loads. Binding rejects record, draft, widget and
browser inputs even in skipped branches and even if the schema contains
those fields. These tests use synthetic identity and membership. Live
navigation, route checks and relationship membership remain deferred.

#### Synthetic group membership

```ts
const member = preparePolicy('INGROUP("g1")', {
  variables: {},
  approvedGroupIds: new Set(['g1']),
})
member({ values: {}, memberships: { g1: true } }) // true
member({ values: {}, memberships: { g1: false } }) // false after revocation
```

Only a literal stable group ID approved by the trusted schema can bind.
Supply a fresh Boolean decision for every referenced group on each evaluation.
Keep these decisions separate from record values and client input. Missing
decisions raise `unavailable`, even under negation or in a skipped branch.
Only the restricted interpreter accepts `INGROUP`. Policies still exclude
`HASPERMISSION`.

### Style dependency checks

`prepareStyle(source, fields)` binds a Boolean condition against declared
scalar fields on `record`. It collects the field names in every branch.
For example, `record.durationSeconds > 8 * 3600` matches a 510-minute
enrolment when the duration is readable.

Call the resulting function with `canRead` and `readField` for the same
current row. The trusted caller maps names to stable field IDs and checks
effective permissions, including widget restrictions. Each evaluation checks
access before reading any values. Even `true || ISNULL(record.notes)` skips
the style if notes are private. Permissions and results are never cached.

Unknown fields and unsupported expressions fail at binding. Denied access,
runtime failures and NULL results produce no match. The synthetic helper
does not render styles, resolve relationships or query live documents.

### Text operations

`record.full_name.trim().toLowerCase().includes("rossi")` trims whitespace
and line terminators from both ends, converts the name to lowercase and
tests for a literal substring. Both `toLowerCase()` and `toUpperCase()` use
locale-independent Unicode case conversion. Conversion can expand text.
The 1,024-unit limit applies to every intermediate result.

- `.length` counts UTF-16 code units. For example, `"😀".length` is 2.
  A declared field named `length` still resolves as a field on a row.
- `includes(text)` takes one text argument. It is case-sensitive, matches
  empty text and performs no Unicode normalization.
- A NULL receiver or argument yields NULL. With `record.notes?.includes("x")`,
  a NULL receiver skips evaluation of the argument. Ordinary calls evaluate
  both operands. Binding checks every argument even in skipped branches.

### Lookups and trust boundary

The trusted caller supplies passive data records and an optional synchronous
`provider(entity)` returning complete, already readable synthetic rows.
Filters use one nonempty object of fixed identifier keys and literal or
declared input values. All keys must match. A NULL key from a field yields
no matches. An explicit `{ employee_id: null }` matches NULL.

- `employees.lookupOne({id: record.employee_id}).full_name` projects one
  declared field. No match yields NULL. Multiple matches fail.
- `enrolments.exists({course_id: record.course_id, employee_id: record.employee_id})`
  returns true on the first row matching both fields and false if none
  match. The row limit applies to the whole supplied collection before
  scanning. A missing provider or unavailable field needed for a comparison
  raises an error. The result exposes only a Boolean.
- `COUNT(enrolments.lookupRecords({course_id: record.id}))` counts all
  matches including rows with NULL fields. Empty sets count as zero.
- `SUM(draft.enrolments, "durationSeconds") / 60` previews minutes.
  `MIN` and `MAX` use the same arguments to find the shortest and longest
  durations. For example, `MAX(draft.enrolments, "durationSeconds") / 60`
  gives 510 for the training draft.
- All three numeric aggregates accept a complete draft collection or lookup
  set and a literal numeric field name. They skip NULL, preserve zero and
  return NULL for empty or all-NULL sets. Any invalid, unavailable or failed
  input aborts the calculation, even after a candidate minimum or maximum
  has been found.

jsep 1.6.0 handles optional chaining, null fallback and ternaries.
`@jsep-plugin/object` 1.3.0 adds lookup objects. jsep accepts some
non-TypeScript forms and drops grouping details. Small source checks
reject semicolons, missing separators, empty groups, increments,
unsupported escapes and ambiguous nullish grouping. Identifiers use
ASCII letters, digits, underscore and dollar signs. The interpreter
validates the entire tree, including inactive branches, before reading
values. It dispatches only approved operations. No formula text becomes
executable code. Dynamic indexing, arbitrary calls, prototype members,
assignments, callbacks, imports, nested lookups and globals are unavailable.

The internal scalar registry in `packages/expressions/src/operations.ts`
binds numeric functions, single-value tests and same-type pairs. Each
scalar call consumes one step plus its arguments. The registry is shared
by both runtimes. Text methods and collection aggregates still bind separately.

Each formula allows 1,024 UTF-16 code units of source, 24 levels of
grouping or AST depth, 128 AST nodes, 1,024 code units per text value,
100 rows per collection and 1,024 work steps per evaluation. Terms,
lookup row scans, filter comparisons and numeric aggregate rows consume steps.
The caller owns provider cost and completeness. The interpreter cannot
authorize data, detect an incomplete array or isolate hostile provider code.
SQL, database access, production policies, assignment rules, dependency
tracking, a formula editor and extensible functions remain deferred.

### Verification and performance

`npm run check` compares 149 formula values, 68 formula errors, 40 policy
outcomes and 7 style outcomes in Node and
headless Chromium using a standalone test bundle. jsep's declarations
use a CommonJS export assignment. The package checks its implementation
with TypeScript's Preserve module mode and exposes a parser-independent
type declaration for NodeNext and ESNext consumers.

Run `node packages/expressions/tests/measure.ts` for local timing. On
Node 24.24.0, median microseconds per call across five 10,000-call batches
after warm-up were as follows.

| Formula | Prepare and run | Reuse prepared expression |
| --- | ---: | ---: |
| Eight-hour threshold | 6.04 | 0.12 |
| Saved participant minutes, six synthetic rows | 9.83 | 0.48 |

These are single-machine observations with no I/O or CI speed threshold.
Keep jsep and reuse a prepared expression while its schema and permissions
remain valid. Prepare again whenever those bindings change.

## Local checks and continuous integration

After `npm ci`, install the Playwright browser once and run the checks
with port 3000 free. Repeat browser installation after Playwright upgrades.

```sh
npx playwright install chromium --only-shell
npm run check
```

GitHub Actions runs the same full check on pull requests, pushes to `main`
and nightly at 02:17 UTC with `main` as the default branch. The nightly
workflow calls `ci.yml`. If pull requests later use a shorter browser run,
keep the full suite in the nightly workflow. Dependabot checks npm and
GitHub Actions weekly.

1. `npm run lint` checks formatting, lint rules and import boundaries with Biome.
2. `npm run typecheck` checks the applications, packages, widget and tests.
3. `npm test` runs SQLite, Fastify, protocol, SDK, hierarchy, expression and field plugin tests with Vitest.
4. `npm run build` compiles the service and builds the shell, Table, Tree Table, Card and field separately.
5. `npm run test:e2e` starts the compiled service and runs the full Chromium suite.

For a narrower Vitest run, use `npm run test:unit` for packages, widgets,
web and server codecs, or `npm run test:integration` for the remaining
server tests. Restart tests require loopback access.

Use `npm run format` to apply formatting locally.

## Phase 0 SQLite findings on Node.js 24.24.0

- Connections enable foreign keys. Use synchronous transaction callbacks
  and trusted SQL. The adapter owns BEGIN, COMMIT and ROLLBACK. It does
  not support nested transactions or asynchronous work.
- With `PRAGMA defer_foreign_keys = ON`, a missing employee fails at COMMIT.
  The transaction remains active until rollback. The same connection can
  then commit another course. Immediate and deferred failures both report
  numeric `errcode` 787, which alone cannot identify the offending field.
- INTEGER results and inserted row IDs use `bigint`, including small values.
  Bind large keys as `bigint` before any precision is lost. JSON transport
  will need an explicit representation.
- The SQLite authorizer identified the originating view and trigger and
  denied a metadata read and update with code 23. The Phase 0 test uses
  one synthetic table. Managed copies now use the connection-wide policy
  described in [managed document metadata protection](#managed-document-metadata-protection).

## Next steps

See the [Phase 0 review and closure](docs/phase-0-review.md). The browser
boundary check signs in against a disposable home and verifies that sandboxed
widgets cannot read cookies or fetch the authenticated identity or document
directory. Continue using synthetic data. The read-only course query is confined to disposable
test servers. See the [roadmap](docs/ROADMAP.md) for remaining Phase 1 checks.

Review the changes after each task. Keep the plan and project instructions
with the repository so new Codex conversations can read them.
