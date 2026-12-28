# Nubbist

Phase 0 currently covers the SQLite adapter in `apps/server`. See the
[development plan](docs/Nubbist-development-plan.md) and [project instructions](AGENTS.md).

## Local checks and continuous integration

Use the Node.js 24 LTS version in `.nvmrc` (with nvm, run `nvm install`
and `nvm use`). From the repository root, run

```sh
npm ci
npm run check
```

GitHub Actions runs the same commands on pull requests and pushes to `main`.
`npm run check` leaves source files unchanged and runs these steps in order.

1. `npm run lint` checks formatting and lint rules with Biome.
2. `npm run typecheck` runs strict TypeScript checks.
3. `npm test` runs the Vitest suite.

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
