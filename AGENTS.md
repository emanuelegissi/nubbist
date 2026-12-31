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
- Use the React-free `@nubbist/i18n` package for language and locale
  resolution, Intl formatters and bundled i18next catalogs. Use react-i18next
  in the shell. Keep shared labels in `packages/i18n/locales/{en,it}/` and
  widget messages in each widget's own catalogs. Rebuild all consumers
  after shared changes. Keep profile settings independent of demo presets
  and reset either preference with JSON null. Omission preserves its value.
- Keep `packages/contracts` and `packages/widget-sdk` independent of React.
  Widgets import public packages only. Build Table, Tree Table, Card and
  Training duration with `npm run build:widget`, `npm run build:tree`,
  `npm run build:card` and `npm run build:field` respectively, then reload.
  Rebuild all consumers after SDK or contract edits.
- Keep Glide inside `packages/table`. Both React 18 grid widgets compose
  `@nubbist/table` and bundle it separately. Rebuild both after grid edits.
  Keep duration rules and hierarchy traversal outside the library.
  Use the field formatter for Canvas, its DOM editor for training edits
  and its DOM renderer in the training Card.
- Keep Safety and unit links in the host. Pass nullable keys and input
  revisions. Scope Card reads independently on the server and cancel stale
  requests. Keep Technical independent. Use CSS for responsive stacking
  and target frames by stable `data-widget` IDs in browser tests.
  Keep the Safety divider in the host CSS grid and preserve live frames.
  Preserve the scripts-only sandbox, per-instance channel and CSP in both modes.
  Exercise real session isolation in Playwright with a disposable home.
  Use `openManagedDocument` in `apps/server/src/document.ts` for every
  managed copy, including reopen and recovery. Keep setup SQL private
  and the authorizer installed. Never use the raw SQLite adapter for
  business access to a managed document. Keep snapshot inspection read-only.
- Open `.nubbist/home.sqlite` through `openHome` before starting the demo.
  Append home migrations in `apps/server/src/home.ts`. Keep home versioning
  and owner protections separate from business databases and demo seeds.
- Run `npm run setup-owner` once in a local terminal for first-owner setup.
  Keep passwords out of arguments and logs. Test credentials and concurrent
  setup only with synthetic users in temporary or in-memory homes.
- Keep home open until Fastify closes. Use the same-origin `/api/auth`
  endpoints for host sessions. Require HTTPS in deployment. Allow HTTP
  only on loopback with `npm run dev` or `npm start -- --loopback-http`.
  Never log cookies, passwords or tokens. Keep demo routes independent.
- Register administration routes under `/api/admin` with the shared session
  and Origin checks. Require live active ownership and recheck inside the
  transaction after asynchronous hashing. Commit each change and its
  ID-only audit record together. Keep credentials and session data out of
  administration responses and audit rows.
- Keep document admission in home. Check active state, live session and
  direct or current group grants on each runtime request, including for
  owners. Expose only ID and name. Activation requires an inspection
  report and a protected managed reopen. Keep grants when suspending.
  Verify record-level isolation in Phase 1.9 when authorized queries exist.
- Keep the account shell at `/` and the public synthetic demo at `/?demo`.
  Preserve Host in the Vite proxy for same-origin auth POSTs. Keep identity
  in React state and session tokens exclusively in HttpOnly cookies.
- Seed `.nubbist/units.sqlite` separately from `examples/units/fixture.sql`.
  Require one complete result of up to 100 units. Expand locally, keep
  parents read-only and allow only checked staff updates. The 1,000-row
  Table scrolling fixture is Playwright-only.
- Keep the synthetic fixture in ignored `.nubbist/training.sqlite`. Tests use
  in-memory or temporary files. Convert whole SDK seconds to whole minutes
  only at the server storage boundary. Keep typing and paste on one parser.
- Keep Sample in the connection-local TEMP table. Use the shared SDK number
  helpers for Table and Card. Freeze the parsing locale when an edit starts
  and retain integer-only Staff validation.
- Keep `packages/expressions` independent of widgets, the SDK and server
  libraries. Validate every branch against an explicit readable schema
  before interpreting. Keep function names invariant and preserve NULL,
  unavailable, invalid and failed values. Use complete synthetic inputs
  only. Keep the public declaration independent of jsep's types. Maintain
  shared Node and Chromium cases in `packages/expressions/tests/examples.ts`.
  Run `node packages/expressions/tests/measure.ts` for optional local timing.
- Use the Node.js version in `.nvmrc` and install with `npm ci`. Install Chromium
  with `npx playwright install chromium --only-shell` before browser tests.
  Run `npm run check` after changes with port 3000 free. It runs `npm run lint`
  (Biome formatting and lint checks), `npm run typecheck`, `npm test`,
  `npm run build` and `npm run test:e2e` against the compiled app.
  Use `npm run format` to apply formatting locally.
  Describe the changed files, actual results and anything still unverified.
  Keep these instructions current as commands change.
