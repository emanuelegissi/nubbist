# Phase 2 runtime and preview integration review

2 January 2027 · Milestone 2.50 · Reviewed through `e564fe2`

**GO WITH CONDITIONS** for validating a small set of data-only page rules.
**NO-GO** for loading persisted policies, enabling production resource
routes or closing Phase 2. The [2.37 review](phase-2-authorization-review.md)
called for an HTTP test of admission and page access. Milestones 2.38–2.49
satisfy that test with server-injected definitions. The next risk is how
the server decides which rules it can trust.

## What changed since 2.37

Evidence below is relative to [apps/server](../apps/server). Requirements
come from the [development plan](Nubbist-development-plan.md) §§8, 10 and 12.

| Area | Verified in the fixture | Remaining boundary |
|---|---|---|
| Session and admission | `src/auth.ts` registers one document for both routes. `src/admission.ts` checks current admission and reads memberships on each request. `tests/admission.test.ts` exercises Fastify with separate users, suspension and grant loss. | Normal startup supplies no fixture. Production directory reads still expose only document IDs and names. |
| Page and resource access | `src/access.ts` selects permitted pages, checks registered source pages and filters links, actions, widgets and fields. Serialized tests cover unlisted access, denial without fallback and revocation. | No command execution or general record authorization. The independently injected course query and fixed manager SQL remain separate. |
| Owner preview | The admin plugin checks the actor. The handler checks the active target and projects that target’s access. Tests compare IDs with runtime responses and assert expected JSON independently. | No policy editor, row-specific preview or administrative override. Preview does not grant record access. |
| Field approval | The remapping test supplies `compareSchema` results to a single read grant and verifies the response after fixture restarts. | The fixture chooses the baseline. No persisted binding ties a review to a grant, operation and schema revision. |
| Revocation | The next request sees membership changes. Metadata responses use `no-store`. | No proof of coordination through worker commits, pending network replies, exports or active browser drafts. |

## Findings before persistence

1. **Validate rules before evaluation.** `registerTestPages` checks page
   and resource IDs, source pages and field bindings. It accepts a typed
   rule array without decoding external data. `allows` skips unrelated
   operations and resources by design. A misspelled operation on a denial
   could therefore leave an allow effective if unchecked data reached it.
   No route currently accepts such rule input. Reject an invalid policy
   as a whole before projecting any metadata.
2. **Bind conditions to the evaluated subject.** The fixture accepts
   zero-argument condition functions. A callback can capture stale state
   or the wrong user. Reloading memberships alone cannot correct that.
   Stored predicates need the restricted expression evaluator and fresh
   target context. Keep callbacks out of the stored representation.
3. **Preserve protected storage.** Section 8 assigns page grants to
   `_nubbist_rules` and listing to `_nubbist_pages`. The current
   `src/document.ts` migration and reopen checks recognize only
   `_nubbist_settings`. Adding tables alone would break protected reopen.
   A later storage increment must address migration, validation, recovery
   and private metadata access together. Keep the business authorizer intact.

## Complexity and next acceptance test

Keep `currentPages` and `projectPages` shared. The preview strips display
content after projection. A second evaluator would duplicate policy logic.
Registration builds resource indexes once. Each projection still scans
rules and rechecks page access per widget or action. There is no measured
need for a permission cache. The largest growth since 2.37 is in
`tests/admission.test.ts`. Reuse its disposable server and keep expected
responses explicit. Avoid another copy of the HTTP harness.

For **2.51**, decode an in-memory array of unconditional page `view`
rules using the §8 example. Supply document identity and known page IDs
from the server. Cover user, group and authenticated subjects, allow and
deny effects, and default denial for an empty set. Compare valid results
with the existing evaluator. Reject malformed subjects, unknown pages,
unsupported operations, predicates and unexpected properties, including
a malformed denial next to a valid grant. Keep mixed-resource fixtures
working. Exclude schema changes, new routes and browser work.

## Local verification

With Node 24.24.0 after `npm ci`, the first full check stopped on
authentication, credential and administration timeouts. An unchanged
rerun of `npm run check -- -- --workers=2` passed Biome, type checking,
731 Vitest tests, production builds and 51 Playwright tests. Fastify
injection covers the fixture routes. Hosted CI, deployment and a browser
preview UI were not verified.
