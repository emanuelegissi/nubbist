# Nubbist

Phase 0 includes the Fastify service and SQLite adapter in `apps/server`
and the React and Mantine shell in `apps/web`. See the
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

## Local checks and continuous integration

GitHub Actions runs `npm ci` and `npm run check` on pull requests and pushes to `main`.
`npm run check` leaves source files unchanged and runs these steps in order.

1. `npm run lint` checks formatting and lint rules with Biome.
2. `npm run typecheck` runs strict TypeScript checks for both workspaces.
3. `npm test` runs the SQLite and Fastify injection tests with Vitest.
4. `npm run build` compiles the server and bundles the web app into their respective `dist/` directories.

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

1. Build the first sandboxed Table and Training duration prototype.
   Enter 08:30, save 510 minutes, reopen and copy 08:30.
2. Work through the remaining §12 Phase 0 experiments and exit tests before Phase 1.

Review the changes after each task. Keep the plan and project instructions
with the repository so new Codex conversations can read them.
