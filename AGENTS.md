# Nubbist

Nubbist turns an existing SQLite database into a multi-user web application.
Use docs/Nubbist-development-plan.md as the design reference. Read §1 and
the relevant phase in §12, then consult the sections needed for the task.
Check the release matrix in §14 before expanding scope. The training register
in §2 is the reference application.

## Development

- Implement one focused, testable change at a time. Keep the requested phase in scope.
- Use strict TypeScript and npm workspaces as the codebase grows. Use the
  built-in node:sqlite through a small adapter. Keep one service and local assets.
- Preserve the business schema. Use synthetic data for tests. Keep real database
  files, credentials and generated outputs out of Git.
- Keep authorization on the server and writes in a common transaction path.
  Preserve rollback, field permissions, and the difference between NULL and omission.
- Keep widgets on public contracts. Keep UI messages localizable in English and
  Italian and formula names invariant.
- Avoid speculative abstractions. Document prototype findings before expanding them.
- Run `npm run dev` from the root for Vite and Fastify. Use `npm run build`
  then `npm start` for the compiled app. Keep shell translations in
  `apps/web/locales/{en,it}/` and API requests relative to `/api`.
- Use the Node.js version in `.nvmrc` and install with `npm ci`. Run
  `npm run check` after changes, as CI does. It runs `npm run lint`
  (Biome formatting and lint checks), `npm run typecheck`, `npm test` and
  `npm run build` for the server and web workspaces.
  Use `npm run format` to apply formatting locally.
  Describe the changed files, actual results and anything still unverified.
  Keep these instructions current as commands change.
