# Nubbist

Phase 0 includes the Fastify service and SQLite adapter in `apps/server`
and the React and Mantine shell in `apps/web`. Two sandboxed Table instances
display synthetic training courses. See the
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

## Table prototype and protocol v0

Choose a course in either table. The shell displays its key below that
instance. Switch between English and Italian to change headings and date
formats. Course titles are fixture data and remain unchanged.

- `packages/contracts` defines strict Zod messages. The React-independent
  SDK in `packages/widget-sdk` exposes `initialize(onLocale)`, configuration,
  locale, one `queryCourses()` call, `select(key)` and `dispose()`.
- Each Table runs in a scripts-only sandbox with an opaque origin.
  The SDK transfers one MessagePort to the explicit parent origin. The
  host checks the frame window, opaque origin, protocol version and random
  session ID before granting access. Further traffic uses only that port.
- The host binds a fixture group to the instance and only accepts keys
  in its response. Fastify exposes two fixed public synthetic projections.
  There is no user identity or production authorization yet.
- Fastify trusts the local `widgets/application/table/dist` build and
  generates a fixed manifest from its two files. The host requests the
  revision by digest and creates a sandboxed `srcdoc` document. CSP permits
  only the matching script and stylesheet hashes. The host blocks frame
  navigation and explicitly denies clipboard permissions. This assumes a
  trusted build directory. Package approval and installation remain future work.

`npm run dev` builds Table once before starting Vite and Fastify. After
widget or SDK changes, run `npm run build:widget` and reload the page.
This also works with a running compiled server. The host does not import
the Table implementation. A changed widget produces a new asset revision.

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
3. `npm test` runs the SQLite, Fastify, protocol and SDK tests with Vitest.
4. `npm run build` compiles the service and builds the shell and Table separately.
5. `npm run test:e2e` starts the compiled service and runs Chromium smoke tests.

Use `npm run format` to apply formatting locally.

The training tests use the unchanged schema in memory. A temporary file tests persistence.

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

1. Prototype the Training duration field in the sandboxed Table.
   Enter 08:30, save 510 minutes, reopen and copy 08:30.
2. Work through the remaining §12 Phase 0 experiments and exit tests before Phase 1.

Review the changes after each task. Keep the plan and project instructions
with the repository so new Codex conversations can read them.
