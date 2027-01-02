# Nubbist implementation roadmap

**2 January 2027 · Phase 2 in progress · Next 2.53**

[Phase 1 review](phase-1-review.md) gives **GO WITH CONDITIONS** for Phase 2.
Keep production record queries disabled until authorization is enforced.

This file owns sequencing and progress. The [development plan](Nubbist-development-plan.md)
owns requirements, architecture and release scope. Use §12 for phase exits,
§13 for verification and §14 for release assignments. [AGENTS.md](../AGENTS.md)
defines the workflow. Keep independent unscheduled items in [TODO.md](TODO.md)
and milestone evidence in the reviews. Update this tracker after each increment.

## Verified complete

Completion here applies to the named increment. Server paths below are
relative to `apps/server`. Browser specs live under root `tests/`.

**Local verification · Node 24.24.0.** After `npm ci`,
`npm run check -- -- --workers=2` passed Biome, type checking, 735 Vitest
tests, production builds and 51 Playwright tests.
Hosted CI and manual deployment remain unverified.

| Milestone | Commit | Evidence and verified boundary |
|---|---|---|
| 0 · Feasibility prototype | `7c8b1af` | [Review and closure](phase-0-review.md), `feasibility.spec.ts`, grid, widget and expression tests. The 0.10 addendum closed the three 0.9 conditions with **GO** for Phase 1. |
| 1.1 · Home database and migrations | `a60b848` | `src/home.ts`, `tests/home.test.ts` verify ordered upgrades, rollback and owner invariants. |
| 1.2 · First owner and local credentials | `699ae81` | `src/setup-owner.ts`, `src/credentials.ts` and credential tests cover bootstrap, concurrent setup and salted password derivation. |
| 1.3 · Authentication and sessions | `adc6fc2` | `src/auth.ts`, `src/sessions.ts` and auth tests cover session rotation, expiry, revocation and Origin checks. |
| 1.4 · Login and authenticated shell | `8622141` | `apps/web/src/Account.tsx`, `auth.spec.ts` and `feasibility.spec.ts` cover sign-in, session loss and separation from the demo. |
| 1.5 · Internationalization and preferences | `0b28821` | `packages/i18n`, auth and browser tests cover bundled English/Italian catalogs, independent overrides, fallback and reset. |
| 1.6a · Administration API | `a50386c` | `src/admin.ts`, `src/administration.ts` and admin tests verify live ownership, user/group changes and transactional audit. |
| 1.6b · Administration UI | `ad10988` | `apps/web/src/Administration.tsx`, `AdminDialog.tsx` and `admin.spec.ts` cover localized user and group management and access loss. |
| 1.6c · Identity and authentication review | `adfedbd` | [Identity review](phase-1-identity-review.md) and password change regressions. **GO WITH CONDITIONS** for registration. The phase exit review follows below. |
| 1.7a · Document registry | `237be8b` | `src/registry.ts` and registry tests verify stable IDs, closed registration, provenance and audited rename. |
| 1.7b · Snapshot staging and validation | `062e0a3` | `src/snapshots.ts` and snapshot tests verify private bounded staging, integrity, foreign keys and cleanup. Input is already buffered. |
| 1.7c · Schema inspection and compatibility | `27084c0` | `src/inspection.ts` and inspection tests verify read-only structural classification. Value-level compatibility remains in 1.8. |
| 1.7d · Reserved metadata protection | `e9ec18a` | `src/document.ts` and document tests verify protected opens, nested views and triggers, rollback, reopen and recovery. |
| 1.7e.1 · Import and registration | `166b11b` | `src/import.ts` and import tests verify internal snapshot import, business DDL and data preservation, reports, audit and recovery. |
| 1.7e.2 · Admission and isolation | `1798780` | `src/admission.ts`, `tests/admission.test.ts` and `feasibility.spec.ts` verify same-schema directory isolation, explicit grants, live membership, restart, rollback and widget denial. Runtime exposes only ID and name. |
| 1.7f.1 · Owner snapshot upload API | `90c1fac` | `src/admin.ts` and `tests/upload.test.ts` verify pre-buffer authorization, account checks, stream limits, revocation, protected pending import, report, audit, rollback and cleanup outcomes. No grants or automatic activation. |
| 1.7f.2 · Upload and review UI | `fc089de` | `apps/web/src/Documents.tsx` and `documents.spec.ts` cover bilingual keyboard upload, inspection, explicit activation, suspension, retained grants, lost responses, cleanup warnings, missing reports, account changes and access loss. |
| 1.7f.3 · Admission UI | `b6c5412` | `apps/web/src/Admission.tsx` and `documents.spec.ts` verify direct and group grants, pending state, overlapping access, last-grant revocation, owner loss and blocked group deletion in English and Italian. Refresh follows activation and group rename by stable ID. |
| 1.8a · INTEGER codecs and cell states | `ff3b286` | `packages/contracts/src/codecs.ts`, `src/training.ts` and `tests/codecs.test.ts` cover signed 64-bit JSON round trips, integer Booleans, exact seconds and minutes, mixed storage in ordinary and STRICT tables, safe diagnostics and omission versus NULL. |
| 1.8b · Numbers and scaled integers | `e562c86` | `packages/contracts/src/codecs.ts`, `src/training.ts` and `tests/codecs.test.ts` cover REAL, exact unit and scale, signed limits, JSON and STRICT SQLite round trips, percentages, excess precision and non-finite inputs. `feasibility.spec.ts` verifies typing, paste and locale changes in Sample. |
| 1.8c · Dates and times | `5d77425` | `tests/codecs.test.ts` and `packages/i18n/tests/i18n.test.ts` cover STRICT SQLite round trips, UTC instants, Unix seconds, invalid calendars and regional input. Both suites passed in America/Los_Angeles and Pacific/Kiritimati. Table and Card share SDK date-only display. |
| 1.8d · Remaining storage mappings | `1f3308b` | `packages/contracts/src/codecs.ts` and `tests/codecs.test.ts` verify exact text, explicit Boolean tokens, typed choice and reference components, JSON syntax and preservation, and read-only BLOBs including NULL write rejection. |
| 1.8e · Permission-aware compatibility | `775ada1` | `src/compatibility.ts` and six cases in `tests/compatibility.test.ts` verify mixed SQLite storage, default denial, authorized counts, partial scans and bounded examples with separate diagnostic permission. |
| 1.9 · Authorized read-only queries | `a9c3c86` | `packages/contracts/src/query.ts`, `src/courses.ts` and admission tests verify a test-only grant, protected reopen, two-document record isolation, revocation, redaction and bounded paging with exact signed keys. |
| 1.10a · Schema comparison | `e8f71f9` | `src/comparison.ts` and six cases in `tests/inspection.test.ts` compare inspection reports and grant-specific bindings. New, removed, remapped and changed targets are excluded from retained approvals. |
| 1.10b · Package boundary and nightly CI | `1a21317` | Two cases in `tests/upload.test.ts` verify HTTP 400 and cleanup for reserved package tables. Separate Vitest commands passed 295 unit and 147 integration cases. Nightly reuses the full CI workflow. All three GitHub YAML files parsed locally. |
| 1.10c · Phase 1 exit | `67cb6e9` | [Review](phase-1-review.md) covers §12, release scope and complexity. Extended `tests/import.test.ts` verifies trigger denial and business rollback after restart recovery. **GO WITH CONDITIONS** for Phase 2. |
| 2.1 · Typed scalar registry | `0667c1f` | [Restricted expressions](../README.md#restricted-expressions) covers seven interpreter functions in `packages/expressions/src/operations.ts`, including `NULLIF`. Node and Chromium agree on 85 values and 32 errors in `packages/expressions/tests/examples.ts`. SQL and policy integration remain deferred. |
| 2.2 · Text operations | `ecafa13` | [Text members](../README.md#text-operations) bind by receiver type. Node and Chromium agree on 102 values and 45 errors including UTF-16 length, case expansion, substring matching, NULL and rejected calls. Declared length fields have separate regression coverage. Interpreter only. |
| 2.3 · Numeric aggregates | `f11c497` | [Aggregate semantics](../README.md#lookups-and-trust-boundary) for `MIN`, `MAX` and `SUM` share a bounded scan in `packages/expressions/src/index.ts`. Node and Chromium agree on 113 values and 53 errors, including empty sets, NULL, zero and failed inputs. Synthetic lookups and drafts only. |
| 2.4 · Entity existence checks | `19b2600` | [Synthetic lookups](../README.md#lookups-and-trust-boundary) reuse bounded equality filters and stop at the first match. Node and Chromium agree on 120 values and 62 errors, including composite keys, NULL, inaccessible fields and limits. Production queries remain disabled. |
| 2.5 · Value-state checks | `03883a9` | [State predicates](../README.md#value-state-checks) distinguish valid values, NULL, incompatible fields and failed calculations. Shared Node and Chromium tests cover 149 values and 68 errors including unavailable inputs and limits. Synthetic interpreter only. |
| 2.6 · Expression contexts | `bcbe021` | [Restricted predicates](../README.md#restricted-policy-expressions) bind only approved operations, require guarded field equality and check all dependencies. Node and Chromium agree on 21 policy and 217 formula cases. No SQL or runtime authorization. |
| 2.7 · Group membership predicates | `d43ffa4` | [Synthetic membership](../README.md#synthetic-group-membership) binds approved group IDs and requires fresh explicit Boolean decisions. Tests cover revocation and missing inputs. Node and Chromium agree on 29 policy and 217 formula cases. No live enforcement. |
| 2.8 · Ordinary access decisions | `c7b6ce5` | [Decision rules](../README.md#ordinary-access-decisions) in `src/access.ts` and eight cases in `tests/access.test.ts` verify default denial, subject matching, group changes, precedence, NULL and failed predicates. Synthetic preselected rules only. |
| 2.9 · Resource and operation matching | `f863570` | `src/access.ts` matches document, resource kind, stable ID and operation before conditions. Six new cases in `tests/access.test.ts` cover unrelated grants and denials, page isolation and empty targets. Synthetic rules only. |
| 2.10 · Page predicate scope | `5aec13c` | [Page scope](../README.md#page-predicate-scope) limits policy inputs to identity and approved groups. Eleven shared Node and Chromium cases and a server test cover inactive branches and page decisions without a row. Synthetic only. |
| 2.11 · Approved entity fields | `ec68225` | [Entity field approvals](../README.md#approved-fields-on-entity-grants) in `src/access.ts` require a matching grant with the field ID. Four access and inspection cases cover grant isolation, denial, remapping and reapproval. Synthetic callers supply current retained IDs per grant. |
| 2.12 · Field rule precedence | `cf21abb` | [Field decisions](../README.md#approved-fields-on-entity-grants) use one entity-qualified field target. Four new access cases verify denial precedence, conditional grants, sibling and key isolation, and reused IDs. Synthetic bindings only. |
| 2.13 · Authorized row projection | `807c2a3` | [Synthetic scalar projection](../README.md#authorized-row-projection) in `src/access.ts` checks read access before invoking field readers. Four new tests cover hidden keys, siblings, duplicate requests, NULL, redacted errors and empty projections. No live queries or row handles. |
| 2.14 · Style dependency authorization | `41293cc` | [Style conditions](../README.md#style-dependency-checks) check all scalar dependencies before reading values. Seven shared Node and Chromium cases plus access and binding regressions cover hidden branches and revocation. No rendering or live queries. The first-owner test timed out once and passed on a full unchanged rerun. |
| 2.15 · SQLite predicate parity | `5072027` | [Duration threshold](../README.md#sqlite-duration-predicate-parity) in `tests/duration-policy.test.ts` compares 240 decisions across two storage modes, 15 values, two thresholds and four rule cases. Fixed test SQL only. |
| 2.16 · Nullable key predicate parity | `49b5578` | [Identity predicates](../README.md#sqlite-nullable-identity-parity) in `tests/identity-policy.test.ts` compare 13 synthetic key pairs and check unavailable inputs and unguarded binding rejection. Fixed SQL only. |
| 2.17 · Department manager isolation | `90fb0fb` | Three [manager tests](../README.md#department-manager-isolation) in `tests/document.test.ts` verify scoped lists, key reads, counts before limits and committed revocation across protected connections. Fixed synthetic SQL only. |
| 2.18 · Manager aggregate isolation | `37278c1` | Three [aggregate cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify course and employee restrictions, hidden-only enrolments, exact projections and revocation. Synthetic SQL with valid integer minutes only. |
| 2.19 · Manager search and ordering | `eb18599` | Three [manager search cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify escaped title matches, stable date ordering across pages, hidden rows, counts and revocation. Synthetic SQL and ASCII case matching only. |
| 2.20 · Manager department filters | `d34027f` | Three [shared filter cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify assigned choices, course and employee isolation, hidden notes and stale selections after revocation. Synthetic protected reads only. |
| 2.21 · Manager reference labels | `f5506ce` | Three [roster cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify duplicate names, ID and label projection, hidden relationships and revocation on both sides. One synthetic query per course. |
| 2.22 · Manager formula isolation | `861b4c6` | Three [formula cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify hidden enrolments, forbidden fields and reevaluation after revocation. Protected synthetic inputs and in-memory aggregates only. |
| 2.23 · In-flight read revocation | `54f64c5` | Three [pending reply cases](../README.md#department-manager-isolation) in `tests/document.test.ts` cover delivery before revocation and withholding a stale course or count after revocation. Synthetic callback and repeated protected query only. |
| 2.24 · Save and assignment revocation | `6ad6d03` | Three [save cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify both commit orderings, rollback of an earlier title edit and rejection of multiple matches with `document.ts`’s optional `requireOne`. Synchronous protected transactions and synthetic title grants only. |
| 2.25 · Unauthorized child rollback | `ff415c5` | Three [roster save cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify a valid commit and rollback of the title and first child after employee access loss or a mismatched parent. Synthetic edits only. |
| 2.26 · Stale update rollback | `40de186` | Three [draft conflicts](../README.md#department-manager-isolation) in `tests/document.test.ts` preserve intervening title edits, minutes edits and child deletion. Original values checked in the synthetic transaction. No client tokens or collection versioning. |
| 2.27 · Concurrent roster additions | `92d2e41` | Three [addition cases](../README.md#department-manager-isolation) in `tests/document.test.ts` verify rejection after a visible addition and successful saves after hidden or other-course additions. Two-row synthetic draft only. |
| 2.28 · Mixed-group page access | `cd1ca42` | [Page decisions](../README.md#ordinary-access-decisions) in `tests/admission.test.ts` verify default denial, grant, explicit denial in either order and membership changes with independent document admission. Synthetic rules and current home memberships only. |
| 2.29 · Listed and unlisted pages | `fb529be` | [Page projection](../README.md#listed-and-unlisted-pages) in `src/access.ts` and two tests in `tests/access.test.ts` verify sidebar order, direct access, denial, unknown IDs and membership loss. Synthetic pages only. |
| 2.30 · Default page selection | `b189527` | Three [launch cases](../README.md#listed-and-unlisted-pages) in `tests/access.test.ts` verify permitted defaults, sidebar fallback and empty navigation with authorized deep links. Synthetic selection in `src/access.ts` only. Full check passed unchanged on retry after two authentication timeouts. |
| 2.31 · Empty sidebar groups | `7328ae0` | Two [sidebar cases](../README.md#listed-and-unlisted-pages) in `tests/access.test.ts` verify empty group removal, order, grouped launch selection and unlisted bookmarks without group disclosure. One synthetic group level in `src/access.ts`. |
| 2.32 · Navigation destinations | `830f271` | Two [navigation cases](../README.md#listed-and-unlisted-pages) in `tests/access.test.ts` verify authored link order, unlisted destinations, denied and unknown IDs and membership loss. Synthetic page summaries only in `src/access.ts`. |
| 2.33 · Page-bound widget access | `e1b2bbe` | Three [widget access cases](../README.md#page-bound-widget-and-action-access) in `tests/access.test.ts` verify independent grants, registration, page substitution, document scope and membership loss. Synthetic registry in `src/access.ts` only. |
| 2.34 · Page-bound action access | `37bc19c` | Four [action access cases](../README.md#page-bound-widget-and-action-access) in `tests/access.test.ts` verify page view and action execute grants, registry isolation, page substitution and membership loss. Shared synthetic decision only. No command execution. |
| 2.35 · Runtime widget metadata | `f18f26c` | Three [metadata cases](../README.md#page-bound-widget-and-action-access) in `tests/access.test.ts` verify display field filtering, registered page checks and membership loss. Synthetic projection only. Full check passed unchanged on retry after authentication and administration timeouts. |
| 2.36 · Runtime field metadata | `6fb0095` | Three [shared field metadata cases](../README.md#shared-field-metadata) in `tests/access.test.ts` verify approvals, denials, direct grants, scope and membership loss. Synthetic projection in `src/access.ts` only. |
| 2.37 · Authorization prototype review | `e22af82` | [Review](phase-2-authorization-review.md) gives GO WITH CONDITIONS for test-only page metadata integration. NO-GO for production resource routes and Phase 2 exit. |
| 2.38 · Test-only runtime page metadata | `18982ad` | [Runtime GET](../README.md#test-only-runtime-page-metadata) in `src/admission.ts` and Fastify tests in `tests/admission.test.ts` verify default route absence, session and admission checks, document isolation, current memberships and serialized navigation. One server-injected fixture only. |
| 2.39 · Test-only direct page access | `20eeba6` | [Runtime page selection](../README.md#test-only-runtime-page-metadata) in `src/admission.ts` and Fastify coverage in `tests/admission.test.ts` verify unlisted access, filtered links, malformed IDs, uniform denial without fallback and live revocation. Fixture only. |
| 2.40 · Test-only widget metadata integration | `dc16808` | [Runtime widget summaries](../README.md#test-only-runtime-page-metadata) in `src/admission.ts` and Fastify coverage in `tests/admission.test.ts` verify selected page scope, denial and membership loss on serialized launch and direct responses. Server-injected fixtures only. |
| 2.41 · Test-only field metadata integration | `3f0a579` | [Runtime field summaries](../README.md#test-only-runtime-page-metadata) in `src/access.ts` and Fastify coverage in `tests/admission.test.ts` verify widget visibility, field approval, denial, entity isolation and membership loss. One synthetic entity binding per widget. |
| 2.42 · Test-only navigation action metadata | `00825cc` | [Runtime action summaries](../README.md#test-only-runtime-page-metadata) in `src/access.ts` with registration and Fastify tests verify source scope, execute permission, destination access and revocation. No command execution. |
| 2.43 · Runtime page registration checks | `0b8bbb0` | [Fixture registration](../README.md#listed-and-unlisted-pages) in `src/access.ts` rejects blank or duplicate page and resource IDs and missing source pages. Three access cases and a Fastify startup test cover grouped IDs, independent registries and invalid sources. Missing destinations remain omitted. |
| 2.44 · Runtime field binding checks | `74f2603` | Four [binding cases](../README.md#test-only-runtime-page-metadata) in `tests/access.test.ts` verify rejection of blank entity and field IDs and duplicate fields per binding. Reuse across widgets preserves entity-specific read permissions. Synthetic registration only. |
| 2.45 · Runtime field approval after remapping | `6cbf332` | [Fastify remapping test](../README.md#shared-field-metadata) in `tests/admission.test.ts` feeds retained field IDs into one entity read grant. The unchanged field survives while the remapped field requires a new approved baseline. Fixture restarts only. |
| 2.46 · Effective-access preview parity | `9149bb1` | [Preview comparison](../README.md#effective-access-preview-parity) in `tests/admission.test.ts` checks three simulated memberships against live Fastify page, widget and field visibility for one admitted user. No preview API. Full check passed on retry after a credential timeout. |
| 2.47 · Test-only administrator preview | `d345044` | [Owner preview](../README.md#test-only-administrator-preview) in `src/admission.ts` and Fastify tests verify owner checks, target admission and membership changes against runtime IDs. Server-injected launch page, widgets and fields only. |
| 2.48 · Test-only direct page preview | `76cc20c` | [Direct preview](../README.md#test-only-administrator-preview) shares runtime selection in `src/admission.ts`. Fastify checks cover unlisted access, owner enforcement, invalid IDs, uniform denial without fallback and membership and admission loss. ID-only fixture responses. |
| 2.49 · Test-only navigation preview parity | `e564fe2` | [Owner preview](../README.md#test-only-administrator-preview) in `src/admission.ts` returns permitted link destination and navigation action IDs. Fastify tests compare runtime and preview after losing destination or execute permission. No labels or execution. |
| 2.50 · Runtime and preview integration review | `d07c8d6` | [Review](phase-2-runtime-review.md) gives GO WITH CONDITIONS for in-memory page rule validation. NO-GO for persisted policies, production resource routes and Phase 2 exit. Full check passed on retry. |
| 2.51 · Page rule input validation | `9b3ca1c` | [Page rule decoder](../README.md#page-rule-input-validation) uses a strict admin contract and server-known page IDs. Access and Fastify tests verify evaluator parity and whole-set rejection including malformed denials. Unconditional in-memory page rules only. |
| 2.52 · Page rule subject references | Working tree | [Page rule decoder](../README.md#page-rule-input-validation) checks user and group IDs against home. Access and Fastify tests cover missing and wrong-kind references, renames, deletion and live membership changes. Proposed rules only. |

### Document management limitations

The [upload API](../README.md#owner-snapshot-upload) buffers up to 64 MiB
per request by default and imports synchronously. The UI allows five minutes
for uploads and refreshes the list on uncertain outcomes. Names may repeat,
so check IDs and times before retrying. A 201 with `cleanupPending` is committed.
Review displays the stored import report. Comparison is internal only.
Manual screen-reader checks and large-upload timing remain unverified.

The Access dialog reloads registrations, grants and membership on open,
refresh and after a change. These are separate requests. The server checks
live admission on each runtime request. The refresh test uses one session
and out-of-dialog API changes. Record queries require separate source authorization.

## 1.8 · Typed values and storage codecs

The [numeric codecs](../README.md#shared-numeric-storage-codecs) use
decimal strings for int64, safe integer seconds for durations and a decimal
string plus unit for scaled amounts. Scale is bounded to 0–100 places.
Training requires positive whole minutes and retains its two-place REAL
Sample in TEMP storage. Exact amount editors and managed queries remain
outside the demo. Cell states are tested on synthetic inputs.

Use §§4, 5, 7, 8, 9 and 12. Separate exact conversion from regional input,
calendar handling and authorized diagnostics. Keep additional date patterns,
time units and decimal TEXT storage in 1.0 per §14.

[Temporal codecs](../README.md#dates-clock-times-and-instants) support
years 0001–9999 and whole seconds. Instants use UTC. Regional date entry
is available through SDK helpers. Training dates remain read-only.

[Text and code mappings](../README.md#text-codes-json-and-binary-storage)
preserve authored content. Binary values expose only byte length after
authorization. Composite key contracts and relationship checks remain
separate from conversion. The first query uses one named integer key component.

[Compatibility reports](../README.md#internal-value-compatibility-reports)
use synthetic projections with server-supplied decisions. No live scan,
report endpoint or activation workflow was added. Admission alone remains
insufficient for reading business data. The course fixture checks isolation separately.

## Remaining sequence

| Order | Status | Completion evidence to plan for |
|---|---|---|
| 2.53 · Page condition context | Next | Bind a trusted synthetic page predicate to the evaluated user and current memberships on each runtime and preview request. Verify target isolation and revocation. Keep the data-only decoder unconditional and production routes disabled. |
| 2 · Remaining authorization and transactional data services | Later | §12 manager isolation, revocation races and atomic failure. |
| 3 · Plugin runtime and spreadsheet experience | Later | §12 independent SDK v1 packages, linked widgets, edits and revocation. |
| 4 · Application generation and customization | Later | §12 training application generation, saved design and authorized navigation. |
| 5 · Forms and business operations | Later | §12 complete training journeys, draft integrity, conflicts and authorized CSV. |
| 6 · MVP release | Later | §§11–13 independent offline installation, transfer, recovery and release verification. |

Split later phases as prerequisites become concrete. End each major phase
with a review and decision before expanding the architecture.

## Discrepancies and decisions to revisit

- **Record access.** The agreed [test-only grant](../README.md#test-only-read-only-course-query)
  covers one user, one document and two fixed course fields. Normal startup
  omits the query route. Phase 2 owns production policy enforcement.
  The exact fixture DDL check does not compare arbitrary schema revisions.
- **Schema changes.** [Comparison](../README.md#comparing-inspected-schemas)
  requires complete reports and server-owned bindings. It flags all views
  after schema changes. It does not persist approvals, replace live checks
  or update the owner UI. Identical definitions cannot reveal data changes.
- **Packages.** Phase 1 enforces §12 at the snapshot boundary by rejecting
  reserved package tables before registration. Manifest and digest validation
  remain deferred to installation in Phase 3 and portable transfer in Phase 6.
- **CI.** Nightly runs the available suite on default branch `main`.
  Dependabot is configured weekly. Expand §11 coverage as concurrent edits,
  plugin compatibility, transfer, accessibility scans and containers become
  available. Release automation belongs to Phase 6.
- **Product decisions.** The TODO request to remove thousands separators
  conflicts with §5 and tested locale examples. Preserve grouping pending
  a decision. Palette, compactness and logo items remain unscheduled.
  §11 licensing decisions remain open before distribution.

## Release boundaries

Implementation numbers are independent of versions. **0.1.0** is the working
prototype milestone. The root manifest still says `0.0.0` and this checkout
has no local tags. Confirm versioning with the user before release work.
**0.9.0** is the feature-complete MVP, **0.9.x** stabilization, **1.0.0** the
first stable release and **1.1.0** the subsequent planned release. §14 governs
each assignment. Unassigned proposals have no release commitment.
