# Nubbist

Phase 0 includes the Fastify service and SQLite adapter in `apps/server`
and the React and Mantine shell in `apps/web`. Two sandboxed Table instances
display synthetic SQLite enrolments with editable durations. A read-only
Card follows the Safety selection. Switch to **Organizational structure**
to try Tree Table with a linked unit Card. See the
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
employee and committed training duration. Escape in the grid clears the
selection. The Technical Table has its own selection. On wide screens
Safety and the Card occupy eight and four columns of a 12-column CSS grid,
with Technical below. Below 56rem the widgets stack in the same order.
Resizing keeps the frames, current selections and drafts mounted.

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
3. `npm test` runs SQLite, Fastify, protocol, SDK, hierarchy and field plugin tests with Vitest.
4. `npm run build` compiles the service and builds the shell, Table, Tree Table, Card and field separately.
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
