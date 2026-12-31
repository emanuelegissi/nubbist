# Phase 1 exit review

**GO WITH CONDITIONS for Phase 2 development.** Keep managed record queries
disabled in normal startup until production authorization is in place.
The agreed server-injected grant proves one read-only source in tests.
Admission alone conveys no record access.

Reviewed `1a21317` plus the recovery regression in this increment against
the [plan](Nubbist-development-plan.md) §§1, 2, 4, 5, 8, 11, 12 and 14.
This closes the Phase 1 conditions in the [identity review](phase-1-identity-review.md).
The [roadmap](ROADMAP.md) links individual milestones. Server tests below
live in `apps/server/tests` and browser tests in root `tests`.

## Exit evidence

| Requirement | Evidence and limits |
|---|---|
| Identity, language and administration | Home, credentials, auth and admin tests exercise migrations, competing bootstrap attempts, active ownership, credential replacement, session expiry and transactional audit. The i18n suite and auth, admin and documents browser specs cover fallback, independent persisted preferences and bilingual controls. |
| Two documents with identical tables | `admission.test.ts` activates both copies. Changing the ID to the other document gives the same denial as an unknown ID. Even a matching source grant fails without admission. Removing membership, suspending the document or losing the session blocks subsequent reads. Normal startup omits the query route. |
| Host and widget isolation | `feasibility.spec.ts` observes host 401 then 200 on session and directory endpoints. Three sandboxed frames cannot read cookies. CSP blocks their fetches before server arrival. `auth.spec.ts` exercises expiry and revocation. |
| Preservation and closed import | Snapshot, import, registry and upload tests cover integrity, foreign keys, original bytes, business DDL, records, SQLite markers, registration and audit rollback. Private copies start pending review. Reserved package tables cause rejection before registration, including mixed-case names. |
| Protected metadata | `document.test.ts` checks installation failure, nested views, triggers, cascades, deferred commit failure and unchanged settings and business rows across initialization and reopen. The extended restart case in `import.test.ts` reconciles interrupted publication, then checks SQLite authorization denial for a trigger chain reading settings and a trigger updating them. A preceding business update rolls back each time. A subsequent protected open verifies identity and version. |
| Inspection, values and query contracts | Inspection tests cover affinity, STRICT, keys, ambiguous relationships and new or remapped fields. Codec and locale tests cover exact round trips and regional dates. Compatibility tests use synthetic permission decisions and restrict counts and examples. The course contract exercises one signed integer key, bounded pages and redaction. |

## Complexity and maintainability

- **Simplify report validation first.** Import rejects unsupported sources,
  activation uses a separate partial shape check in `admission.ts`, and the
  shell parses `inspectionReport` in contracts. These can drift. For example,
  the activation check accepts any nonempty columns array while the shell
  requires typed column descriptions. Home currently stores server-generated
  reports. Before extending the format, test the same persisted examples
  against both consumers and share the required review fields. Keep full
  inspection details for comparison and retain the independent protected reopen.
- **Keep the recovery checks.** A home transaction cannot roll back filesystem
  publication. The private hard link identifies a file safe to remove after
  interruption. The authorizer probes detect failed installation. Each has a
  distinct regression. A generic storage layer would add another path to audit.
- **Keep prototypes small.** The fixed course DDL and grant are narrow test
  scaffolding. Replace them when the shared authorized query path can run the
  isolation cases. Avoid per-entity routes or a second policy engine. Measure
  protected reopen and schema enumeration on representative workloads before
  adding connection caching.
- **Keep UI changes local.** Access refresh combines three requests, so the
  displayed membership and grants can reflect different instants. Live server
  checks remain authoritative. Avoid introducing a global cache for this dialog.

## Conditions and release scope

1. Phase 2 must bind approved field IDs, enforce page, row and field decisions
   and test revocation during reads and commits. Stored import reports and
   internal schema comparison alone cannot authorize a changed schema.
   Exercise composite keys, manager isolation and owner recovery separately.
2. Phase 1 accepts standalone snapshots only. Package contents remain untrusted.
   Verify manifests and exact digests for installation in Phase 3 and keep
   transferred applications closed for review in Phase 6.
3. Keep the full nightly run as coverage grows. Add concurrency, plugin,
   transfer, accessibility and container cases with their features. The §14
   release assignments are unchanged, including OIDC and additional codecs
   in 1.0. No backlog items were promoted.

## Local verification

On Node 24.24.0, `npm ci --prefer-offline` followed by
`npm run check -- -- --workers=2` passed Biome, type checking, 442 Vitest
cases in 25 files, production builds and 51 Chromium cases. The restart
case was extended in place. All database exercises used synthetic data.
Hosted CI, Dependabot, production TLS, physical terminal echo, manual
screen-reader testing and large-upload performance remain unverified.
