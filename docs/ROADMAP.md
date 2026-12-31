# Nubbist implementation roadmap

**31 December 2026 · Phase 1 in progress · Next 1.7f.1**

Implementation baseline `1798780` on main. No feature work is underway.
No blocker was found for the upload boundary.

This file owns sequencing and progress. The [development plan](Nubbist-development-plan.md)
owns requirements, architecture and release scope. Use §12 for phase exits,
§13 for verification and §14 for release assignments. [AGENTS.md](../AGENTS.md)
defines the workflow. Keep independent unscheduled items in [TODO.md](TODO.md)
and milestone evidence in the reviews. Update this tracker after each increment.

## Verified complete

Completion here applies to the named increment. Phase 1 still needs its exit
tests and review. Server paths below are relative to `apps/server`. Browser
specs live under root `tests/`.

**Local handoff verification · Node 24.24.0.** `npm run check` passed Biome,
type checking, 384 Vitest tests and production builds. With eight Playwright
workers, 38 of 40 passed. Account management and password change timed out
(`admin.spec.ts:43`, `auth.spec.ts:169`). The full rerun with
`npm run check -- -- --workers=2` passed all stages including 40 browser tests.
The timeout cause remains unconfirmed. Hosted CI and manual deployment were
outside this handoff.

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
| 1.6c · Identity and authentication review | `adfedbd` | [Identity review](phase-1-identity-review.md) and password change regressions. **GO WITH CONDITIONS** for registration. Remaining exit work is tracked below. |
| 1.7a · Document registry | `237be8b` | `src/registry.ts` and registry tests verify stable IDs, closed registration, provenance and audited rename. |
| 1.7b · Snapshot staging and validation | `062e0a3` | `src/snapshots.ts` and snapshot tests verify private bounded staging, integrity, foreign keys and cleanup. Input is already buffered. |
| 1.7c · Schema inspection and compatibility | `27084c0` | `src/inspection.ts` and inspection tests verify read-only structural classification. Value-level compatibility remains in 1.8. |
| 1.7d · Reserved metadata protection | `e9ec18a` | `src/document.ts` and document tests verify protected opens, nested views and triggers, rollback, reopen and recovery. |
| 1.7e.1 · Import and registration | `166b11b` | `src/import.ts` and import tests verify internal snapshot import, business DDL and data preservation, reports, audit and recovery. |
| 1.7e.2 · Admission and isolation | `1798780` | `src/admission.ts`, `tests/admission.test.ts` and `feasibility.spec.ts` verify same-schema directory isolation, explicit grants, live membership, restart, rollback and widget denial. Runtime exposes only ID and name. |

## Next milestone · 1.7f — Document management interface and upload

**Proposed split.** The HTTP boundary, review flow and grants have separate
failure cases. Complete and verify one increment per development task.
Use §§2, 4, 6, 8 and 10. **Next** starts only 1.7f.1.

### 1.7f.1 · Owner snapshot upload API — ready

Reuse the existing owner administration plugin and `importDocument`. Accept
one consistent standalone SQLite snapshot with a display name. No UI, path
input, row import, automatic activation, grants or business query in this step.

Acceptance criteria

- Check live active ownership and same-origin write rules
  before buffering a large body. Check the expected account when supplied,
  as in existing admin requests. Recheck authorization before committing.
  The current admin `preHandler` runs after body parsing. Test access loss.
- Enforce the configured snapshot byte limit at HTTP ingress, including
  requests without a declared length. The current staging default is 64 MiB.
  Reject empty, oversized, malformed and unsupported input safely. Never
  derive a storage path from an upload name or expose paths, SQL or secrets.
- A valid synthetic upload produces one protected copy, one pending registration,
  a retrievable owner report and one import audit. Preserve the source and
  business schema. No runtime access is granted, even to the uploading owner.
- Exercise success, denial, invalid input, interrupted upload, rollback and
  cleanup with disposable homes. Distinguish committed imports needing cleanup
  from failed imports so callers avoid duplicate retries. Document the API,
  review the diff and pass `npm run check`.

### Remaining 1.7f increments — planned

- **1.7f.2 · Upload and review UI.** Extend owner administration with a compact,
  keyboard-accessible English/Italian upload, list and report flow. Exercise
  explicit activation, return to review, retained grants, errors, account
  changes and access loss in Playwright. Preserve authored names and schema text.
  Account for the JSON-only client and its 15-second timeout in
  `apps/web/src/admin.ts`. After an uncertain upload result, check the list
  before retrying.
- **1.7f.3 · Admission UI.** List and change direct and group grants by stable ID.
  Test revocation, overlapping grants, pending state, denied access and
  `group_has_grants` feedback in both languages. Keep the public demo separate.

## Remaining sequence

| Order | Status | Completion evidence to plan for |
|---|---|---|
| 1.8 · Typed values and storage codecs | Planned | Exact round trips, date-only and localized number cases, cell states, NULL versus omission, mixed storage and permission-aware compatibility. |
| 1.9 · Authorized read-only queries | Planned | Typed entity/key/query contracts and one explicitly authorized source. Repeat the two-document URL substitution test against different business records. Prove admission alone cannot read them. |
| 1.10 · Nightly CI and Phase 1 review | Planned | Add the full available nightly suite. Reconcile all §12 Phase 1 obligations, rerun exit tests, record outstanding risks and issue a readiness decision. |
| 2 · Authorization and transactional data services | Later | §12 manager isolation, revocation races and atomic failure. |
| 3 · Plugin runtime and spreadsheet experience | Later | §12 independent SDK v1 packages, linked widgets, edits and revocation. |
| 4 · Application generation and customization | Later | §12 training application generation, saved design and authorized navigation. |
| 5 · Forms and business operations | Later | §12 complete training journeys, draft integrity, conflicts and authorized CSV. |
| 6 · MVP release | Later | §§11–13 independent offline installation, transfer, recovery and release verification. |

Split later phases as prerequisites become concrete. End each major phase
with a review and decision before expanding the architecture.

## Discrepancies and decisions to revisit

- **Phase 1 exit remains open.** No reported increment is missing. The identity
  review predates the managed connection and admission work. Directory tests
  cannot establish isolation of business queries. Before 1.9 agree on the
  narrow source authorization needed ahead of Phase 2's full policy engine.
- **Schema changes and packages.** §12 requires detection of new or remapped
  fields and validation of imported packages. Initial inspection and a saved
  report do not compare revisions. The importer rejects reserved objects.
  Plan a focused schema-comparison increment before Phase 1 exit and reconcile
  package rejection with §12. Keep installation in Phase 3 and portable
  transfer in Phase 6. Do not silently drop either Phase 1 obligation.
- **CI.** Only `.github/workflows/ci.yml` exists. The root check combines
  unit and integration cases under `npm test` and runs the full browser suite.
  Reconcile §11's separate scripts, missing Dependabot configuration and
  nightly coverage in 1.10. Release automation belongs to Phase 6.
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
