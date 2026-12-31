# Nubbist

Nubbist turns an existing SQLite database into a multi-user web application.
The assistant maintains the implementation roadmap and delivers one milestone
at a time. The user owns product direction, major decisions and Git commits.
Make routine decisions independently. Consult the user before substantial
changes to behavior, scope, architecture, stack, security, dependencies,
compatibility or release assignments. Never commit, push or create releases
without an explicit request.

## Planning workflow

- Start with `docs/ROADMAP.md` (implementation order and status) and
  `git status`. Inspect existing changes and identify the first incomplete
  milestone. Read §1, the relevant phase in §12 and applicable sections of
  `docs/Nubbist-development-plan.md` (authoritative product, architecture and
  release specification). Use §2 for training. Check §14 before changing scope.
  Keep `docs/TODO.md` for independent unscheduled defects and improvements.
  Never promote backlog work into the MVP silently.
- Verify prerequisites in code and tests. State scope, exclusions, risks and
  acceptance criteria. Flag contradictions explicitly. Split oversized work
  into independently testable increments. Keep this file for durable guidance.
- Implement only the selected increment. Prefer the smallest solution within
  existing boundaries. Avoid speculative abstractions and unnecessary dependencies.
  Add regression tests and update documentation.
  Run `npm run check`, fix regressions and review the diff for complexity.
- At completion update the roadmap with evidence, limitations and deferred
  work. Mark complete only when acceptance criteria pass. Report changed
  files, actual results and unverified checks. Suggest a concise Git commit
  message, identify the next milestone and stop before starting it.
- At each major phase end compare with the specification and release matrix.
  Review correctness, security, maintainability, duplication, coherence,
  integration and regression coverage. Record concise evidence and a GO,
  GO WITH CONDITIONS or NO-GO decision in `docs/phase-*-review.md`.
  Document prototype findings and simplify before expanding architecture.

## Short commands

- **Next** — plan, implement, test and document the next increment.
- **Plan** — describe the next increment and acceptance criteria only.
- **Status** — summarize completed, current and remaining work and blockers.
- **Review** — assess implementation against the development plan.
- **Simplify** — identify complexity and propose improvements before editing.
- **Update plan** — reconcile the specification and roadmap with agreed
  decisions and verified evidence.
- **Roadmap** — show the implementation sequence and progress.

## Development

- Use strict TypeScript, npm workspaces, one self-hosted service, local assets for offline use
  and the built-in `node:sqlite` adapter. Preserve business schemas and data.
  Use synthetic data and temporary or in-memory databases for tests. Keep
  real databases, secrets and generated files out of Git.
- Use Node from `.nvmrc` and `npm ci`. Install Chromium with
  `npx playwright install chromium --only-shell`. Free port 3000 for
  `npm run check` (Biome lint and formatting, typecheck, Vitest, production
  build and Playwright against the compiled app). Use `npm run format`
  locally. Keep commands current.
- Run `npm run dev` at root for Vite and Fastify, or `npm run build` then
  `npm start`. Require HTTPS in deployment. HTTP is loopback-only via dev
  or `npm start -- --loopback-http`. Preserve Host through Vite. Keep
  requests relative to `/api`, accounts at `/` and the public synthetic
  demo at `/?demo` independent of identity and managed documents.
- Keep UI compact and accessible. Use React-free `@nubbist/i18n` for language
  and locale resolution, Intl and bundled i18next catalogs. Use react-i18next
  in the shell. Keep English and Italian messages in `apps/web/locales/{en,it}/`,
  `packages/i18n/locales/{en,it}/` and widget-owned catalogs. Preserve document
  content and formula names. Keep profile preferences independent of demo
  presets. JSON null resets either preference and omission preserves it.

## Identity and storage

- Open `.nubbist/home.sqlite` via `openHome` before demo startup and keep it open
  until Fastify closes. Append migrations in `apps/server/src/home.ts`. Keep
  home versioning and owner protections separate from business files and seeds.
- Use `npm run setup-owner` once locally in a terminal. No password arguments
  or logging of passwords, cookies or tokens. Test credentials and concurrent
  setup only with synthetic users in disposable homes. Keep identity in React
  state and session tokens only in HttpOnly cookies via same-origin `/api/auth`.
- Default deny on the server. Use the common transaction path. Preserve rollback,
  field permissions and NULL versus omission. Use shared session and Origin
  checks under `/api/admin`. Require active ownership and recheck in the
  transaction after asynchronous hashing. Commit each effective change and
  ID-only audit together. Exclude credentials and sessions from responses
  and audits in administration.
- Admission lives in home. Check active state, live session and direct or
  current group grants on every runtime request, even for owners. Directory
  responses expose only ID and name. Activation needs an inspection report
  and protected reopen. Suspension retains grants. Verify record isolation
  with authorized queries in 1.9.
- Inspect snapshots read-only. Use `openManagedDocument` in
  `apps/server/src/document.ts` for every managed copy, reopen and recovery.
  Keep setup SQL private and the authorizer installed. Never use the raw
  adapter for business access to managed documents.

## Widgets and fixtures

- Use public packages only in widgets. Keep contracts and widget SDK React-free.
  Build Table, Tree Table, Card and Training duration with `npm run build:widget`,
  `npm run build:tree`, `npm run build:card` and `npm run build:field` respectively,
  then reload. Rebuild all consumers after shared changes.
- Keep Glide inside `packages/table`. Both React 18 grids separately bundle
  `@nubbist/table`. Rebuild both after grid edits. Keep duration rules and
  hierarchy traversal outside. Use field formatting for Canvas, the DOM editor
  for training edits and DOM rendering in the training Card.
- Host Safety and unit links with nullable keys and input revisions. Scope Card
  reads independently on the server and cancel stale requests. Keep Technical
  independent. Preserve live frames, the CSS divider and stacking, scripts-only
  sandbox, per-instance channel and CSP in both modes. Target stable `data-widget`
  IDs and test real session isolation in Playwright with a disposable home.
- Seed `.nubbist/units.sqlite` separately from `examples/units/fixture.sql`.
  Require one complete result up to 100 units. Expand locally, keep parents
  read-only and allow only checked staff edits. The 1,000-row grid is Playwright-only.
- Keep synthetic training in ignored `.nubbist/training.sqlite`. Convert whole
  SDK seconds to whole minutes only at server storage. Share typing and paste parsing.
  Keep Sample in connection-local TEMP storage. Use SDK number helpers in Table
  and Card, freeze the edit locale and keep Staff integral.
- Keep `packages/expressions` independent of widgets, SDK and server libraries.
  Validate all branches against a readable schema before interpreting complete
  synthetic inputs. Distinguish NULL, unavailable, invalid and failed values.
  Keep public declarations independent of jsep types. Share Node and Chromium
  cases in `packages/expressions/tests/examples.ts`. Optional timing uses
  `node packages/expressions/tests/measure.ts`.
