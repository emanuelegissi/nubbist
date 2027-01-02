# Phase 2 authorization prototype review

2 January 2027 · Milestone 2.37 · Reviewed through `6fb0095`

**GO WITH CONDITIONS** for one test-only integration of admission and page
metadata. **NO-GO** for production resource routes or Phase 2 completion.
The [development plan](Nubbist-development-plan.md) §12 permits fixture
definitions until Phase 4. It still requires enforcement on requests.
Today the tests supply the connection between admission and resource
decisions. No production request exercises both.

## Evidence and gaps

Paths below are relative to [apps/server](../apps/server).

| Requirement | Verified boundary | Remaining risk |
|---|---|---|
| §8 admission | `src/admission.ts` resolves the session and checks active documents and current direct or group grants. Directory and detail return ID and name. `tests/admission.test.ts` covers owner isolation, suspension and membership changes. | The mixed-group test calls `allows` itself after a separate HTTP request. It cannot catch a handler that uses the wrong principal, document or stale memberships. |
| §§8 and 10 resource checks | `src/access.ts` and `tests/access.test.ts` cover denial precedence, independent page and widget/action grants, navigation, display fields and row projection. | Only tests import the evaluator. Callers supply trusted rules, complete memberships, valid registrations and bound conditions. There is no runtime metadata endpoint or validation of persisted policy definitions. |
| §8 field approval | `src/comparison.ts` identifies unchanged mappings. The evaluator requires approved IDs for each entity grant and operation. | No live path binds retained IDs to the corresponding grant. Shared metadata tests do not establish visibility for row-dependent conditions. Never infer collection-wide permission from a sample row. |
| §§8–9 and 12 manager isolation | `tests/document.test.ts` exercises protected SQLite queries, assignment changes, both save orderings and atomic rollback. | Its SQL encodes the fixture policy directly. The separate injected query in `src/courses.ts` reads a fixed schema. Neither demonstrates a general authorized query or command service. |
| §§8 and 10 revocation | The pending reply fixture compares two bounded reads before a synchronous callback. Metadata tests recompute after membership changes. | These tests do not cover worker commits, network handoff, ongoing exports, active drafts or browser cache removal. |

## Complexity and integration decisions

- Keep one evaluator. Keep the shared field-read target, display-field
  projection and page-bound resource check. The latter must still check
  the registered page on direct requests.
- Page definitions, widget registrations and rule targets repeat IDs.
  For the next fixture use one document-scoped definition and the existing
  page projection. Avoid separate navigation and direct-access policies.
  Validate references before loading persisted definitions.
- Page checks repeat per widget and each decision scans the supplied rules.
  Keep the simple traversal for small fixtures. Measure representative
  inputs before indexing rules. Cross-request permission caching would
  introduce a revocation obligation.
- Keep the fixed course grant and manager SQL as regression fixtures.
  Neither should become a general grant mechanism. The two-row roster
  comparison and repeated read are bounded experiments.
- §12 still requires the policy editor, effective-access preview, authorized
  queries and audited commands. The separate audited owner override in §8
  must remain explicit. Ordinary owner requests get no implicit grant.

## Next acceptance test

Use Fastify injection with a disposable home and server-supplied fixture
pages and rules for a single document. Exercise the §10 runtime metadata
GET through the existing session and admission checks. Load current
membership from home and call `projectPages` for the admitted document.
Limit the response to authorized navigation and launch page summaries.

Verify the route is absent without the fixture. Verify unauthenticated
requests fail, inaccessible documents reveal no metadata, and direct
document admission alone yields no page titles. Change group membership
between requests in the same session and inspect the serialized response
for denied IDs, titles and links. Keep records, writes, browser changes
and persistent policy changes outside this increment.

## Local verification

After `npm ci`, `npm run check -- -- --workers=2` passed lint, type
checking, 715 Vitest tests, production builds and 51 Playwright tests.
The browser suite covers existing routes. The proposed metadata request
remains untested. Hosted CI and deployment were not verified.
