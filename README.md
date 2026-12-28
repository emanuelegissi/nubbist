# Nubbist starter

This is a Phase 0 starting point. The application and UI have yet to be built.
The design is in [the development plan](docs/Nubbist-development-plan.md)
(version 29). Project instructions for Codex are in [AGENTS.md](AGENTS.md).

## Local baseline

Use Node.js 24 LTS with npm and Git. The exact runtime tested is recorded
in .nvmrc. If you use nvm, run `nvm install` and `nvm use` here.

```sh
node --version
npm test
```

The two tests use Node's built-in TypeScript support and test runner.
They need no installed packages. The first loads the §2 schema in memory
and stores a valid enrolment. The second explicitly rolls back after a
foreign key error and checks that no parent or child remains. These smoke
tests exercise SQLite directly. They do not yet test a Nubbist server.

## First Codex task

Open this folder in VS Code. Start a Codex chat and paste the following.

```text
Read AGENTS.md and sections 2, 3, 11 and 12 of docs/Nubbist-development-plan.md.
Run npm test to verify the baseline. Implement only the first Phase 0 task.
Set up the minimal npm workspace for apps/server, strict TypeScript and
the node:sqlite adapter. Move the two existing checks to Vitest through
the adapter and add a deferred foreign-key failure at COMMIT. Verify
that the transaction rolls back and the connection remains usable.
Preserve the training schema. Keep npm test working, run the type check
and tests, and report the results. Leave the UI and later phases for
separate tasks.
```

## Next steps

1. Probe 64-bit keys and SQLite authorizer controls on the chosen runtime.
2. Add the initial CI checks from §11 for the code that exists.
3. Build the first sandboxed Table and Training duration prototype.
   Enter 08:30, save 510 minutes, reopen and copy 08:30.
4. Work through the remaining §12 Phase 0 experiments and exit tests before Phase 1.

Review the changes after each task. Keep the plan and project instructions
with the repository so new Codex conversations can read them.
