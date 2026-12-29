# Nubbist Phase 0.9 review

29 December 2026 · main · `30e9df48263b6205a5cad45ddfbfb78599b58dfa`

## Executive summary

**GO WITH CONDITIONS.** Retain the SQLite adapter, Glide integration, isolated application frames, shared Table library and restricted expression interpreter. The prototype demonstrated the riskiest data path end to end. A keyboard edit in the sandbox reached SQLite, refreshed the linked Card, survived reload and copied back as formatted text. A second grid application used the same library with a different row model. No evidence warrants replacing Glide.

Two demonstration gaps remain. **Localized numeric entry, paste and redisplay are missing.** A responsive viewport change worked with focus intact, but there is no direct host resize interaction across a frame. The security exit also needs a narrower claim. Chromium blocked access to seeded browser state and a health request. No authenticated API exists. SQLite denied the tested metadata accesses under a test-only policy. Treat this checkout as a local synthetic demonstration.

The local clean install and full check passed on the first run. **253 Vitest cases and 23 Playwright cases passed.** The corresponding hosted push job succeeded. The report below distinguishes observed behavior from inferences and lists the conditions for closing Phase 0.

## Scope and evidence

Reviewed [AGENTS.md](../AGENTS.md), [README.md](../README.md), the [complete plan](Nubbist-development-plan.md), tracked workspace sources, fixtures, tests, build configuration, lockfile and CI. Paths below are repository-relative. No application, test, dependency or plan edits were made. Extra observations used temporary scripts outside the checkout and synthetic data. No Phase 1 work was started.

- Fedora 45 Toolbx, Intel Core i7-1260P, Node **24.24.0** from NVM matching `.nvmrc`, npm **11.21.3**, bundled SQLite **3.54.1**, headless Chromium **161.0.8219.4**. Timing observations are local unless marked hosted.
- `npm ci` installed 273 packages. npm reported zero known vulnerabilities and a deprecated transitive dependency. This is a point-in-time install result.
- `npm run check` passed Biome on 81 files, five strict TypeScript invocations, 10 Vitest files, all production builds and six Playwright specs. Vitest reported 643 ms and Playwright 11.7 s. A separate JSON Vitest run supplied the distribution below.
- `npm run dev` started Vite on loopback port 5173 and Fastify on 3000. The proxied health response was OK, the local HMR socket opened and both examples loaded. Local SQLite file hashes were unchanged. Playwright started `npm start -- --memory` on 3000. An additional compiled `createServer` run used an ephemeral loopback port and a temporary on-disk training database.
- In both modes a browser route allowed only the local origin for HTTP requests. Training, Organizational structure, both languages and editors worked with zero external requests observed. This demonstrates local runtime assets. It assumes a running local service and installed dependencies. No disconnected installation, physical network isolation or HMR source edit was attempted.

## Requirements verification matrix

The rows split the eight §12 Phase 0 bullets and the exit test into independently checkable claims. **Verified** means observed for the specified prototype. **Partially verified** means only part of the stated boundary was exercised. **Missing** means there is no matching implementation or demonstration. **Deferred by design** identifies a conditional action or a later milestone. Test names ending in `.spec.ts` are under `tests/`.

| §12 requirement | Status | Evidence and extent |
|---|---|---|
| 1 · Workspace, lockfile and §2 fixture | Verified | Ten workspaces in `package.json`, clean `package-lock.json` install. `examples/training/schema.sql` matches the plan SQL verbatim. `apps/server/src/training.ts` seeds synthetic data. |
| 1 · Protocol v0 scoped query, selection and edit | Verified | `packages/contracts/src/index.ts`, SDK `session.ts`, web `widgetSession.ts`, `widget.spec.ts`, `duration.spec.ts` and server duration tests. Fixed scopes only. |
| 1 · PR and main CI, format, lint, import boundaries, types, builds and SQLite tests | Verified | `.github/workflows/ci.yml`, `biome.json` restricted imports and root scripts. Local and hosted checks passed. Repository merge protection was not verified. |
| 1 · Browser smoke and total CI time | Verified | 23 Chromium tests. Hosted job log spans 86.46 s including setup and cleanup. See measurements. |
| 2 · English and Italian offline shell and widget catalogs | Verified | `apps/web/locales/{en,it}/shell.json`, widget-local dictionaries and locale messages. Local-only browser runs and `widget.spec.ts` preserve both selections. |
| 2 · Localized numeric entry, paste and grid redisplay | Missing | No locale-sensitive numeric grid field. Staff accepts integer digits only. Decimal and five-digit observations below. |
| 3 · Independently built Table iframe with duration ES module | Verified | `apps/server/src/widgets.ts`, `apps/web/src/widgetSession.ts`, SDK `field.ts`. One module registration observed in the tested frame after reload. |
| 3 · Same field in basic Card | Verified | `widgets/application/card/src/main.ts` calls the plugin DOM renderer. `card.spec.ts` and the temporary-file save confirm the linked value. |
| 3 · Production sandbox, clipboard and asset restrictions | Partially verified | Compiled scripts-only frames, hash CSP, local revisions and user clipboard events exercised. Exact package approval, authenticated deployment and full navigation controls remain unproven. |
| 4 · Second package reuses grid with different row model | Verified | Both grid entry points import `@nubbist/table`. `tree.spec.ts` works with Table asset requests blocked. |
| 4 · Bounded §7 SDK read and local expansion | Verified | `examples/units/fixture.sql`, `apps/server/src/units.ts`, `hierarchy.ts` and `tree.spec.ts`. One complete read, Genova stations visible, no branch fetch. |
| 5 · 8/4 layout and narrow stacking | Verified | Interpreted as spans on the §6 twelve-column layout. `apps/web/src/style.css` switches at 56 rem. `card.spec.ts` checks 1200 → 390 → 1200 px and frame identity. |
| 5 · Resize across iframe boundary | Partially verified | Viewport changes resize the frames. `grid.spec.ts` drags a column inside Glide. No host resize handle or drag crossing the embedded surface was tested. |
| 5 · Focus, selection and links survive responsive resize | Verified | Additional 1280 → 390 → 1280 px run in both modes retained the focused textbox, draft, key 101 and Fire safety Card. See manual limits below. |
| 6 · Extended codes and deferred failure at commit | Verified | `apps/server/tests/training.test.ts` checks 2067, 1555, 1299, 275 and 787. Deferred writes finish before COMMIT fails. |
| 6 · Failed child leaves no parent | Verified | Immediate and deferred errors leave zero courses and enrolments. Same connection then commits. Independent §13 replay below. |
| 7 · Optional chaining, null fallback, typed comparisons and lookup objects | Verified | `packages/expressions/src/{parse,index,operations,values}.ts`, training examples and 98 shared Node/Chromium outcomes. |
| 7 · Disallowed syntax fails before evaluation | Verified | `expressions.test.ts` rejects invalid inactive branches and checks binding before provider reads. Runtime branch evaluation short-circuits. |
| 8 · Canvas drawing and scrolling | Verified | `grid.spec.ts` instruments real text draws, reaches row 1,000, evicts the first accessible row and restores selection on return. |
| 8 · DOM fallback and module failure | Partially verified | Card DOM render, HTML editing, accessible cell text and unavailable/read-only grid behavior work. Missing and modified field builds tested in Table. No demonstrated automatic alternate grid if Canvas fails or dedicated Card renderer failure test. |
| 8 · Accessible keyboard editing and focus restoration | Verified | Arrow navigation, Enter, Escape, status, invalid input and focused cells after save/cancel in `grid.spec.ts`, `duration.spec.ts` and `tree.spec.ts`. Scope is Chromium automation. |
| 8 · Driver 64-bit keys, rollback and authorizer controls | Verified | `sqlite.ts`, `connection.test.ts` and `training.test.ts` verify signed endpoints, 2⁵³+1, inserted IDs, range rejection, rollback and authorizer source/action. |
| Exit · Widget cannot read host session | Partially verified | `widget.spec.ts` denies parent DOM, storage and cookie access with seeded markers. Real signed-in session lifecycle absent. |
| Exit · Widget cannot directly call authenticated API | Missing | A no-CORS fetch to health rejects. No authenticated route exists to establish this stronger claim. |
| Exit · Business views and triggers cannot access reserved metadata | Partially verified | One view read and one trigger update on synthetic `_nubbist_settings` both denied with code 23. No general runtime policy. |
| Exit · Load Training duration over v0 without rebuilding Core | Verified | All four individual builds touched only their own output. Compiled Core loaded the rebuilt module through the v0 application manifest and SDK registration. |
| Exit · Enter 08:30, observe 510 minutes, reopen and copy | Verified | Browser, independent SQLite reader and clipboard probe below, supported by `duration.spec.ts` and `apps/server/tests/duration.test.ts`. |
| Exit · Record memory, load and scroll timings | Verified | Repeated measurements below. Browser heap is a partial memory measure. |
| Exit · Replace failing grid adapter | Deferred by design | Conditional action. No adapter failure observed in the tested workflows. |
| Later milestones · Identity, metadata admission, general authorization, v1, designer and deployment | Deferred by design | §12 assigns these to Phases 1–6. §13 describes broader acceptance evidence. §14 schedules production hierarchy work after MVP. |

## Functional observations

**Duration and persistence.** On the compiled temporary-file server I edited Safety course 101 from 08:00 to 08:30. The linked Card showed 08:30. A separate read-only SQLite connection read 510 minutes for employee 11. After reload I selected the cell, copied, opened the editor, replaced its draft and pasted back 08:30. Server tests additionally close and reopen the database and service. Browser and injection tests together cover 08:30 → 30,600 s → 510 min, 09:15 → 33,300 → 555 and 27:30 → 99,000 → 1,650.

**Errors and linking.** Duration typing and paste share the parser. Zero and invalid minutes fail. Presets, adjustments, changing language mid-draft and cancelling work. A simulated HTTP 409 retained the draft and triggered no extra Card read. Server tests independently reject stale, malformed, out-of-scope and read-only writes. Safety links by key, Technical stays independent. Late Card startup, superseded requests, empty input, matching save refresh, source replacement and independent failure are covered. Navigating between examples deliberately remounts the example subtree. Draft survival across such navigation was never established.

**Numbers.** In both modes I entered `1234.56` in English and pasted `1234,56` with Ctrl+V after switching to Italian. Both produced `aria-invalid=true`. Italian `1.234` also failed. In a separate fresh compiled run I saved `12345` for Centrale. The grid showed `12345` and the Italian Card showed `12.345`. This is consistent with the whole-number staff constraint, `/^\d+$/` in `widgets/application/tree-table/src/staff.ts`, `String(row.staff)` in its grid and `toLocaleString` in Card. The plan's decimal example requires a separate numeric demonstration. HH:MM and translated labels do not establish it.

**Hierarchy.** Eleven self-referencing units live separately from training. The server reads at most 101 to detect overflow, returning no partial tree above 100. The client checks completeness, unique keys, parent presence and reachability from roots. Tests cover multiple roots, cycles, ordering, initial depth two, expand/collapse, arrow keys, flat mode, selection, staff persistence and rejection of incomplete data. Hiding a selected descendant clears the link. Parent changes are outside the write contract.

**Manual or further environment verification.** Repeat keyboard-only entry and exit across frames with a screen reader, visible focus at zoom, touch resizing and native clipboard commands on supported systems. Exercise actual pointer crossing once a host resize affordance exists. Confirm locked-down browser policies, physical offline deployment and session expiry with an authenticated service. Playwright checks accessible descendants and focus, not spoken output, visual contrast or every browser's clipboard policy.

## Architecture assessment

| Boundary | What the prototype establishes | Cost or limitation |
|---|---|---|
| Core | Fastify serves the shell, fixed assets and two SQLite fixtures. React 19 and Mantine own navigation, layout, status and links. Server and shell import contracts. No private widget imports found. | Routes and package IDs are hard-coded. The compiled service still needs the workspace layout, SQL files, dependencies and built assets. |
| Public contracts and SDK | Strict Zod envelopes and a React-free SDK isolate transport. Widgets use public packages. The Card uses plain DOM. No raw SQL, credential or arbitrary request method is exposed. | v0 embeds courses, units, groups, durations and a named registration event. All contexts expose the same method list. Runtime guards enforce which calls work. This is a feasibility API. |
| Grid composition | Glide lives in `packages/table`. The library owns row-key selection, column widths, drawing, keyboard actions, clipboard and dialog focus. Widgets supply visible rows and cell behavior. | Linear selection searches and fully materialized rows fit these fixtures. Rendering virtualization says nothing about database paging. Prefix hit testing and accessibility focus depend on Glide behavior. |
| React coexistence | Both grids bundle React/DOM 18.3.1 with Vite deduplication inside each build. Web uses 19.3.1. No React objects cross realms. Glide 6.0.3 declares support through 18, Mantine 9.9.2 requires the 19 line. | Duplicate runtime bytes, separate type resolution and per-frame state. Forcing a single root React version would leave a peer conflict. |
| Field composition | A local ES module registers synchronously through an SDK event before DOMContentLoaded. Table calls `format` for Canvas text and opens the plugin editor. Card calls `render`. `contracts/src/training.ts` shares the eight-hour excess rule. | The event assumes startup ordering and one known module. The field shares the application realm. Formatting and parsing receive no locale argument in `FieldPlugin`, although DOM contexts do. A localized number example will test this limitation. |
| Localization | Shell JSON and bundled dictionaries work offline. Locale snapshots refresh open widgets in place. | Language selects en-US or it-IT and Europe/Rome is fixed. Separate preferences, persistence and fallback helpers belong to Phase 1. Both Table and Card turn a date-only value into an instant before formatting. Revisit before supporting arbitrary zones. |
| Expressions | An independent package uses jsep and its object plugin, binds the whole tree and interprets typed operations. There is no framework, database or SDK dependency. | Standalone parity leaves live document integration open. jsep discards syntax details, so `parse.ts` masks strings and checks delimiters and operator grouping. Keep the grammar small and regression-test parser upgrades. |
| Builds and CI | One local check chain feeds Actions. The job has read-only contents permission and checkout credentials disabled. Import rules restrict private paths and UI dependencies in selected packages. | Biome patterns are a partial guard, with no full workspace graph or exhaustive prohibition of SDK/server dependencies in expressions. The web typecheck also owns Card, field, SDK and contract tests. Widget sources require rebuild and reload during development. |

**Build independence.** After the full build I ran `npm run build:widget`, `build:tree`, `build:card` and `build:field` separately. Modification times changed only for the corresponding JS/CSS or field JS/manifest. Compared file hashes were identical before and after each rebuild, including Core. The separate browser run then used those outputs. This verifies rebuilding unchanged packages. SDK and shared library changes still require rebuilding consumers. No edited version upgrade or independently distributed installation was attempted.

## Security and integrity assessment

### Browser and protocol

- `WidgetHost.tsx` sets `sandbox="allow-scripts"`, no referrer and denies clipboard APIs, camera, microphone and geolocation. Clipboard conversion uses user copy/paste events with plain text. The shell sets `frame-src 'none'` and `frame-ancestors 'none'` in both modes. The generated srcdoc defaults to no resources, allows specific script and style hashes and blocks base URLs and forms. Chromium runs the local inline builds in this configuration.
- `widgets.ts` reads fixed paths and hashes files. Manifest IDs, versions, capabilities and revision shapes are validated. Revision URLs are immutable and mismatches return 404. The host rejects embedded closing tags and relies on browser CSP for executable hashes. Modified scripts and a missing field were exercised. **Trust starts at the local build directory and service.** The same service supplies hashes and bytes. A new local build gets new hashes automatically. There is no independent administrator approval record. A field can see the containing widget's data and exercise its capabilities.
- `widgetSession.ts` checks the expected frame window, opaque origin, UUID, protocol and one transferred port. The origin string alone identifies no individual widget. Subsequent messages use a dedicated port, strict shapes and phase checks. Allowed and editable sets come from the scoped projection. Card requests must match the current key and revision. Stale reads are aborted and superseded results ignored. An injected cross-scope selection closes only that channel.
- Host disposal aborts outstanding work, closes the port, clears grants and clears source selection. A subsequent frame load revokes the instance. SDK disposal settles pending reads and writes. Contract and session tests cover unexpected messages, duplicate initialization, timeout and interrupted saves. There is one outstanding write per instance. A timeout or page exit can follow a committed write. Reload reconciles uncertain results. Client cancellation cannot guarantee database rollback.
- **Missing defensive evidence.** Test wrong-source and stale handshakes in a real browser, pending writes during navigation, history restoration after pagehide, blocked or throwing Card modules, attempted direct requests against a credentialed test endpoint and server-side receipt counts. A rejected fetch alone cannot prove no request arrived. No demonstrated byte or rate limits for messages before cloning, asset size limits, or per-widget CPU containment. Hash approval and sandboxing do not address every denial of service or navigation path.

### Server and SQLite

- `main.ts` binds loopback. `server.ts` always registers fixture routes. The host uses omitted credentials. **Any caller reaching these routes can choose a fixture scope.** Fixed employee/department joins, allowed edit keys, separate Safety lookup and staff-only updates constrain demonstration data. They establish no user identity, document permission, revocation or audit trail. Keep real data out. Exclude these routes from any deployment with real documents.
- Fixed parameterized statements and strict request validation keep SQL server-side. The training key identifies a course for one fixed employee. Updates compare the expected value, check scope in SQL and require exactly one change in the transaction. This handles stale values but cannot detect an intervening change back to the same value. Both routes use the same synchronous transaction helper. No general command service is needed to validate this result.
- `sqlite.ts` enables foreign keys and bigint reads, rejects unsafe numeric bindings and rolls back an active transaction after failed work or COMMIT. It assumes trusted synchronous, non-nested callbacks. A separate replay of §13 on the compiled adapter produced reversed dates **275**, duplicate enrolment **1555**, zero minutes **275**, missing employee **787**. Each left **0 courses / 0 enrolments**. The valid case left **1 / 2**. No field-level explanation follows from a constraint code alone.
- The adapter preserves signed 64-bit keys. v0 accepts only positive one-to-nine-digit key strings and does not transport composite identity. A successful driver test cannot validate full JSON key round trips. The fixture also assumes supported values and converts minutes to number seconds. Mixed storage classes and exact business codecs remain open.
- Only `apps/server/tests/training.test.ts` installs the authorizer. It denies a view read and trigger update by source on one synthetic reserved table, verifies unchanged metadata and no inserted course. No fixture connection installs that policy. Before admitting transferred databases, cover all reserved names, indirect and nested accesses, operations, connection reopening and trusted maintenance paths. Also cover lock contention, busy/rollback recovery, simultaneous clients and revocation when those paths exist. Synchronous SQLite work shares the server event loop.

### Expression boundary

`prepare` binds allowed variables, fields, entities, operators and function/method names before receiving values. Lookup objects are restricted to declared filters. Computed and prototype access, arbitrary calls, assignments and inactive forbidden branches are rejected. Evaluation uses fixed functions, no generated code. Ordinary own data properties exclude inherited values and getters. Strict equality distinguishes NULL, ordinary arithmetic and ordering propagate NULL, Boolean operations short-circuit with three-valued logic and nullish fallback handles genuine NULL. Missing, invalid and failed values remain distinct. Division by zero and non-finite results fail.

Limits include 1,024 source or value string units, depth 24, 128 AST nodes, 100 rows per collection and 1,024 evaluation steps. A trusted caller supplies the readable schema, ordinary data and complete bounded synthetic results. Provider work happens outside the step budget. AST limits apply after parsing. There is no wall-clock isolation, permission engine, SQL translation or exact general decimal arithmetic. The parity test builds a temporary Vite bundle and compares **77 values and 21 error cases** with the same entry executed directly in Node. It tests runtime parity independently of Fastify.

## Performance measurements

### Production artifacts

Vite-reported decimal kB, raw / gzip. These are individual artifact sizes. JSON wrapping, caching, repeated field inclusion and actual transport encoding affect network cost.

| Output | JavaScript | CSS |
|---|---:|---:|
| Web | 374.76 / 113.85 | 273.44 / 40.60 |
| Table | 423.07 / 136.82 | 9.38 / 2.44 |
| Tree Table | 425.79 / 137.94 | 9.90 / 2.55 |
| Card | 97.44 / 28.03 | 0.40 / 0.29 |
| Training duration | 4.04 / 1.75 | — |

Shell HTML is 0.43 / 0.28 kB and the favicon is 463 bytes. The six emitted server JS files total 12,380 bytes before dependencies. Expressions have no shipped standalone browser bundle. Tree Table and Table each include the grid, but navigation loads only the current example's applications.

### Application startup and incremental frame cost

One running compiled service, fresh Chromium contexts, 1280 × 950 viewport, en-US, loopback-only routing. Three samples per condition in varied order. Routing disables normal HTTP caching. To approximate fewer frames I returned 404 for excluded manifests. The remaining host includes error UI. I observed the connected status and Card content via DOM changes and the first fixture title via Canvas text calls. Times start at navigation. Heap is CDP Runtime used JS heap after requested garbage collection one second after load.

| Active widgets | Median JS heap MiB | Median time to last observed widget marker, ms | Individual times, ms |
|---|---:|---:|---|
| None | 2.40 | — | — |
| One Table | 4.67 | 163 | 163, 157, 175 |
| Two Tables | 5.81 | 181 | 190, 181, 176 |
| Two Tables and Card | 6.80 | 193 | 200, 190, 193 |

With all three widgets, median navigation load event end was **32 ms**, connected status **70 ms**, empty Card content **121 ms**, first grid title **188 ms**. Load event completion understates useful startup time. The differences between median heaps were **+2.27 MiB**, **+1.14 MiB** and **+0.99 MiB** respectively. These are estimates of incremental cost for these application instances, including data and runtimes. They cannot isolate bare iframe overhead. The page target may omit separate processes, native allocations, GPU and Canvas buffers. No peak RSS or long-session leak conclusion follows.

### Grid and expression repeats

`npm run test:e2e -- tests/grid.spec.ts -g virtualizes --repeat-each=3 --workers=1` passed three times. The test substitutes 1,000 Safety records at the HTTP boundary. The normal server still caps each training projection at ten rows.

| Sample | Navigation to first course draw, ms | Frame median / p95, ms | JS heap before → after, MiB | Accessible rows at bottom |
|---|---:|---:|---:|---:|
| Full check | 327 | 17 / 17 | 20.5 → 22.7 | 5 |
| Repeat 1 | 221 | 17 / 17 | 20.4 → 22.6 | 5 |
| Repeat 2 | 215 | 17 / 17 | 23.0 → 19.9 | 5 |
| Repeat 3 | 231 | 17 / 17 | 20.4 → 22.6 | 5 |

The 60 scripted scroll intervals measure animation callback cadence. They do not measure displayed frames, input latency or database throughput. First text is a draw call. Heap here includes test instrumentation and has no forced collection. It is not comparable to the preceding heap series. The earlier README timings used a different development baseline. No trend or performance gate is inferred.

`node packages/expressions/tests/measure.ts` and a separate prepare-only loop used one warm-up and the median of five 10,000-call batches per case on Node. Units are microseconds per call.

| Training case | Parse and bind only | Prepare and run | Reuse prepared operation |
|---|---:|---:|---:|
| Duration above eight hours | 5.59 | 5.93 | 0.15 |
| Filter enrolments, sum seconds and divide by 60 | 8.56 | 9.95 | 0.40 |

These are separate runs with in-memory inputs, including loop overhead. Reuse is promising for repeated evaluations. No database access, browser timing or production cache policy is implied.

### CI time

- Local wall time was **19.634 s** for `npm ci` and **30.338 s** for `npm run check`, **49.972 s combined** with Chromium already installed.
- The [hosted check job for this push](https://github.com/emanuelegissi/nubbist/actions/runs/52453763614/job/162265891697) succeeded. First and last job log timestamps were 05:06:12.613 and 05:07:39.075 UTC, **86.46 s**. Step-start intervals were approximately 7.7 s for install and 18.7 s for browser setup. The check began at 05:06:43.809 and the browser pass line appeared 54.8 s later. This single job fell within §11's stated aim. Queue time and runner provisioning before logs are excluded.

**Sizing gap.** §13 proposes 100,000 rows, 20 columns and ten concurrent sessions at prototype baseline. There is no such existing workload or ordinary paged query path. The current mock bypasses SQLite and cannot answer cold/warm production capacity, p95 query/save latency, server memory, busy failures or lost updates under concurrency. Those measurements remain outstanding. No extrapolation or new thresholds were used.

## Maintainability assessment

Counts use physical lines including blanks and comments in tracked `src` TypeScript, TSX, declarations and CSS. Test lines include colocated tests, workspace test directories, root browser tests, helpers, parity examples and the timing script. Configuration, SQL fixtures, JSON catalogs, static assets, generated outputs and dependencies are excluded. Case counts use Vitest JSON and Playwright's executed tests. Zero local cases can still mean substantial browser coverage.

| Workspace or suite | Source lines | Test/support lines | Vitest | Playwright |
|---|---:|---:|---:|---:|
| apps/server | 317 | 317 | 23 | — |
| apps/web | 686 | 0 | 0 | — |
| packages/contracts | 147 | 94 | 14 | — |
| packages/expressions | 558 | 407 | 183 | — |
| packages/widget-sdk | 240 | 148 | 9 | — |
| packages/table | 363 | 0 | 0 | — |
| widgets/application/table | 127 | 0 | 0 | — |
| widgets/application/tree-table | 337 | 57 | 3 | — |
| widgets/application/card | 144 | 0 | 0 | — |
| widgets/field/training-duration | 190 | 38 | 21 | — |
| tests | — | 759 | — | 23 |
| **Total** | **3,109** | **1,820** | **253** | **23** |

The six browser specs distribute cases across Card 5, duration 5, expression parity 1, grid 2, tree 5 and widget isolation 5. Expressions account for 183 of 253 Vitest cases, many parameterized. Test counts give little assurance about host event ordering or real session isolation. Host lifecycle and selection changes merit targeted negative scenarios ahead of more happy-path examples.

### Largest files and complexity

| File | Lines | Review finding |
|---|---:|---|
| `packages/table/src/index.tsx` | 270 | Selection, custom painting, dialog cleanup and keyboard focus interact. Preserve the shared component and test its behavior when upgrading Glide. |
| `packages/expressions/src/index.ts` | 245 | Binding and typed evaluation must agree across nested lookups and aggregates. Retain the single entry point and explicit allowlists. |
| `apps/web/src/widgetSession.ts` | 244 | Highest coordination risk. It builds srcdoc, validates handshakes, tracks grants, performs HTTP, aborts stale work and owns disposal. Test transition order before changing v0. |
| `apps/web/src/style.css` | 209 | Mostly layout and presentation. No structural problem demonstrated. |
| `widgets/field/training-duration/src/duration.ts` | 185 | Validation, clipboard and draft behavior are coupled by design. Preserve one parser. |
| `packages/widget-sdk/src/session.ts` | 167 | Mirrors the other end of the protocol. Explicitly test both ends for shutdown and timeout agreement. |

**Simplification opportunities.** The 363 shared library lines serve both grids without importing training rules. The two widgets still define their own cells and behavior, which is appropriate. Keep the small keyed link in `App.tsx`. Avoid a generic event bus, grid hierarchy or separate formula service. Training and unit PATCH handlers duplicate expected-value checks, response mapping and transaction orchestration. Consolidate only when the common command path acquires shared policy or audit obligations. Similar date and locale code in two widgets is a concrete candidate for Phase 1 helpers. Repeated manifest calls reread and hash local assets even for unchanged builds. Measure that cost before adding a cache.

### Dependency review

- Installed versions from `npm ls --depth=0` and the lockfile include Fastify 5.12.10, @fastify/static 11.0.0, Zod 4.6.7, Vite 8.4.6, TypeScript 6.0.3, Biome 2.6.12, Vitest 4.1.12, Playwright 1.66.1, jsep 1.6.0 and @jsep-plugin/object 1.3.0. UI versions are listed above.
- **No confirmed unused direct dependency** after comparing manifests, imports, scripts, type/config usage and installed peer declarations. Glide requests lodash 4.18.1, marked 4.3.0 and react-responsive-carousel 3.2.23 as installed peers, even though the example uses plain text cells. Mantine requires the matching hooks package. These explain much of the apparent excess. This was a static review, without removal experiments.
- `npm explain babel-merge` traces deprecated 3.0.0 through Linaria to Glide. Root Linaria minimatch overrides and split React typings add upgrade work. Recheck peer ranges and overrides on the next grid update. Direct third-party lockfile licenses are predominantly MIT with Apache-2.0 tooling and Biome's dual declaration. Transitive redistribution and license compliance remain unreviewed.

## Development plan discrepancies

| Plan expectation | Prototype finding and proposed interpretation |
|---|---|
| §12 requires an authenticated API exit before §12 Phase 1 introduces sessions. | Split the evidence into a credentialed test-only boundary now and an actual signed-in regression during Phase 1. Keep both claims visible until proved. |
| §§4, 8 and 12 require reserved metadata protection before actual metadata migrations. | Driver feasibility passed. Require connection-wide enforcement when registering documents, before accepting untrusted snapshots. |
| §§3, 6 and 7 propose React Grid Layout and SDK sizing. | CSS already preserves live frames for ordinary responsive changes. Test direct manipulation separately. Delay a layout dependency until designer behavior requires it. |
| §7 describes synchronous drawing or text and DOM or text fallbacks. §12 says DOM fallback. | The prototype uses formatted Canvas text and a working DOM Card/editor. Missing modules show unavailable state. Clarify the failure case to test before committing to a second grid renderer. |
| §3 proposes the broader stack and §11 includes Dependabot and milestone versioning. | Only `ci.yml` is tracked under `.github`. No Dependabot file. Root version remains 0.0.0 while §11 calls the prototype 0.1.0. Review numbering before distribution. Phase 0.9 here is a review step, distinct from MVP release 0.9.0. |
| §13 describes a past SQLite 3.55.0 check and says adapter and SDK work remains. | This runtime embeds 3.54.1. The repeated rollback cases passed here. The historical note understates current adapter and SDK evidence. |
| §13 proposes baseline sizing before the production query path exists. | Retain these small measurements as interaction evidence. Schedule the full workload when paging and realistic concurrent reads and writes exist. Avoid setting release budgets from mock data. |

The most valuable validated choices are the single local service, SQLite transaction boundary, public contracts, one application frame per instance, a shared trusted field module within each frame, host-mediated key links, row-model composition and one interpreter across runtimes. Keep advanced hierarchy queries, import/export expansion, visual link tooling and user-defined extensions in their §14 releases or backlog. None is needed to close this review.

## Prioritized recommendations

### A. Must resolve before Phase 1

1. Demonstrate English and Italian numeric entry and paste on a small synthetic decimal value, preserving the original parsing locale during an edit. Assert equal canonical values, localized redisplay and ambiguous-input rejection. Keep staff integral and the business schema unchanged.
2. Close the direct resize question with a minimal host-side resize exercise across an active frame. Verify pointer completion, focus, selection, draft and Card state. If viewport reflow alone is intended, record that narrower acceptance decision explicitly.
3. Establish what the security exit can prove before authentication exists. Exercise a test-only cookie-protected endpoint with a successful host control and server-observed request counts for frame attempts. Record the synthetic metadata test's exact scope. Explicitly assign the real API and universal metadata enforcement checks to Phase 1 before accepting real data.

### B. Resolve during Phase 1

1. Separate demo routes from admitted documents. Establish default deny, session checks and document isolation. Run the two-document URL substitution exit test and compare business schemas before and after registration. Verify real credentialed browser isolation and expiry.
2. Install and test the metadata policy on every relevant connection before admitting snapshots. Cover indirect reads/writes, reopened connections and failure recovery. Preserve rollback and add lossless typed keys, composite identities, exact storage codecs and distinct NULL, omitted, invalid and unavailable states.
3. Centralize language and regional preferences, date-only handling and numeric parsing. Reuse the Phase 0 numeric cases. Add lifecycle tests for navigation, pending operations and locale changes. Extend CI as Phase 1 features arrive.

### C. Defer to a later phase

- Require administrator approval for exact package digests and dependencies before opening installation to outside packages. Test package replacement, renderer failures and resource limits with protocol v1. Keep field code explicitly trusted within its application.
- Exercise full §13 sizing, concurrency, busy handling and long-session memory on a representative data path before making capacity claims. Include accessibility and cross-browser checks in the appropriate usability and release milestones.
- Keep shared commands, full policy evaluation, designer interaction, deployment packaging and production hierarchy behavior in their planned phases. Avoid expanding the synthetic API into a general framework.

### D. Optional improvement

- Capture a small repeatable measurement recipe alongside future results. Track hosted job duration separately from local check time. Inspect dependency update automation, the deprecated transitive chain and import-guard coverage at the next maintenance pass.
- Clarify the README's remaining Phase 0 checklist and the distinction between graceful unavailability and fallback rendering when documentation next changes.

## Phase 1 readiness decision

Proceed once the three A items have evidence or an explicit acceptance decision covering the outstanding criterion. Retain the current architecture and keep all use synthetic until the Phase 1 identity and document boundaries are established. This review grants no deployment clearance.

**GO WITH CONDITIONS**

## Phase 0.10 closure — 29 December 2026

This addendum updates the readiness decision for the three section A conditions. The preceding review, matrix and measurements describe the earlier revision. The tested Phase 0.10 working tree is based on `f511d54`. Local CI passed. Hosted CI has not run on the uncommitted changes.

| Condition | New evidence | Remaining limits |
|---|---|---|
| A1 · Localized numeric editing | **Verified.** `packages/widget-sdk/src/numbers.ts` and `numberEditor.ts` serve both grids. The Card uses the same formatter. `numbers.test.ts` and `tests/feasibility.spec.ts` exercise grouped and ungrouped values, signs, zero, invalid and ambiguous text, paste, and an English draft retained while labels switch to Italian. Selected-cell paste, editor paste and typing produced the same 1234.56 from `1234.56` and `1234,56`, displayed as `1,234.56` and `1.234,56` respectively. Typed `-12,345.67` and pasted `-12.345,67` both sent the number `-12345.67`. Staff rejected a fraction and both unit displays showed `12.345` in Italian. | Sample uses two display places, at most twelve whole digits and JS numbers. A single group mark without a decimal part is rejected for Sample. Server tests verify scoped updates, conflicts and connection-local TEMP storage. The business schema stays unchanged. Exact monetary codecs and independent regional preferences remain outside this demonstration. |
| A2 · Cross-frame resizing | **Verified.** `apps/web/src/App.tsx` and `style.css` keep the existing grid. Chromium dragged the host separator over Card and Safety, reached nine and five columns and released over the frame. Further motion left the split unchanged. The focused 27:30 draft survived. Escape returned focus to the selected cell. Arrow keys, Home and End changed the split with divider focus retained. Key 102 and the First aid Card survived. Both frame session IDs and the open draft survived keyboard resizing, narrow stacking and return. | Pointer capture and keyboard behavior were tested in Chromium. Touch devices, screen readers and other browser engines still need manual verification. The split is transient. |
| A3 · Synthetic security boundary | **Verified for Phase 0.** Only `tests/feasibility.spec.ts` registers the protected route on a separate loopback server. The host received 401 before a synthetic HttpOnly cookie and 200 with it. Both Tables and the Card attempted credentialed no-CORS fetches. Each denied cookie access with SecurityError and produced a CSP `connect-src` violation on fetch. A final host control returned 200. The server recorded exactly those three host requests and zero widget requests. Normal development and compiled startup returned 404 for the route. | This tests direct fetch under the existing iframe policy. Real authenticated endpoints, expiry, authorization and broader transport coverage require the Phase 1 service. Fixture routes still have no user authentication. |

**SQLite authorizer scope.** In `apps/server/tests/training.test.ts` one in-memory connection installs a callback for operations on synthetic `_nubbist_settings` with a non-null source. The view `exposed` causes a denied SQLITE_READ and the trigger `change_settings` a denied SQLITE_UPDATE. Both statements fail with code 23. The setting stays unchanged and the triggering course insert leaves no row. The test allows direct reads for verification. It establishes callback feasibility for these two paths only. No mandatory production policy exists. Phase 1 must protect all reserved metadata on every document connection, including nested operations and reopened connections, before admitting transferred data.

**Verification.** On pinned Node 24.24.0, `npm run check` passed Biome, strict type checks, 277 Vitest cases, production builds and 27 Chromium cases. Separate `npm run dev` and `npm start` checks confirmed health, visible divider and linked sample display. The two local database files were unchanged. The full §13 sizing exercise depends on production queries and concurrency. The earlier bounded measurements remain historical observations.

**Phase 1 readiness — GO.** The three feasibility conditions are closed under the clarified §12 scope. Proceed with identity and document isolation work in Phase 1. Continue using synthetic data until those controls are implemented and verified. Deployment remains outside this decision.
