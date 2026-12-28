# Nubbist

Phase 0 includes the Fastify service and SQLite adapter in `apps/server`
and the React and Mantine shell in `apps/web`. Two sandboxed Table instances
display synthetic SQLite enrolments with editable durations. See the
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

Open [the compiled shell](http://127.0.0.1:3000). Fastify serves the built
assets and API from one local process. Both modes use bundled English
and Italian catalogs and default to English unless the browser uses Italian.

The shell requests `GET /api/health` on load and on **Check again**.
A response of `{"status":"ok"}` confirms the server is reachable. This
check does not open a database.

## Training duration prototype

Click a duration button in either HTML table. Type or paste `08:30`, then
press Enter or **Save**. Reopen the cell or reload the page to check the
stored value. Escape and **Cancel** discard the draft. Copy a focused cell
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
  There is no authentication. These are local demo routes.
- The host binds the group and checks the editable keys. Fastify independently
  checks the allowlist, department, employee and expected stored minutes.
  A single transactional update changes only `enrolments.minutes`.
- Protocol v0 supports one outstanding save per frame. A stale value or an
  unconfirmed save leaves the draft visible. Reload to check the stored value
  before retrying. Comparing the previous duration cannot detect a change
  followed by a return to the original value.

### Plugin loading and isolation

`packages/contracts` validates messages with Zod. The React-independent SDK
in `packages/widget-sdk` exposes the Table channel and a small DOM field
contract for non-null values. Each scripts-only iframe uses a dedicated
MessageChannel after the host verifies its window, opaque origin, protocol
version and random session ID.

Fastify trusts the local Table and Training duration build directories.
It serves the assets by revision. The host checks the fixed manifest and
allows only matching script and stylesheet hashes in the sandbox CSP.
The independent `index.js` runs once as an inline ES module in each Table
iframe. All duration cells share it. The field has the privileges of its
containing Table and no separate channel. A blocked module leaves the Table
selectable with an editor-unavailable message. There is no installation
or administrative approval system.

`npm run dev` builds both plugins once. After editing a plugin, rebuild it
and reload the page. These commands also work with the compiled server
running. Rebuild both consumers after changing their shared SDK.

- `npm run build:field` builds `widgets/field/training-duration`.
- `npm run build:widget` builds `widgets/application/table`.

## Local checks and continuous integration

After `npm ci`, install the Playwright browser once and run the checks
with port 3000 free. Repeat browser installation after Playwright upgrades.

```sh
npx playwright install chromium --only-shell
npm run check
```

GitHub Actions runs the same checks on pull requests and pushes to `main`.

1. `npm run lint` checks formatting, lint rules and import boundaries with Biome.
2. `npm run typecheck` checks the applications, packages, widget and tests.
3. `npm test` runs SQLite, Fastify, protocol, SDK and field plugin tests with Vitest.
4. `npm run build` compiles the service and builds the shell, Table and field separately.
5. `npm run test:e2e` starts the compiled service and runs Chromium smoke tests.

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
  denied a metadata read and update with code 23. The test installs a
  policy for one synthetic table. Production access rules remain open.

## Next steps

Work through the remaining §12 Phase 0 experiments and exit tests before Phase 1.

Review the changes after each task. Keep the plan and project instructions
with the repository so new Codex conversations can read them.
