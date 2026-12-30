# Phase 1 identity review

**GO WITH CONDITIONS for starting document registration.** The identity
layer supplies stable users and groups, active sessions and live owner
checks. Registration can build on these. Keep real documents closed until
the remaining Phase 1 admission, metadata and isolation tests below pass.
An owner badge or a valid session alone grants no document access.

This review covers 1.1 through 1.6b at `ad10988` plus the working-tree
corrections described here. It follows [AGENTS.md](../AGENTS.md) and
the [development plan](Nubbist-development-plan.md) §§1, 4, 8, 12 and 14.
All database exercises used synthetic accounts and disposable homes.

## Implemented requirements and evidence

| Area | Behavior checked | Evidence |
|---|---|---|
| 1.1 · Home | The SQLite adapter enables foreign keys. Ordered migrations and version updates commit together. Reopening retains IDs and data. A newer version fails without modification. Home stays open until Fastify closes. | `apps/server/src/{sqlite,home,server}.ts`, `apps/server/tests/home.test.ts` |
| 1.2 · First owner | Terminal-only setup hides passwords and checks confirmation. A conditional insert under the writer lock prevents a second bootstrap. A membership failure rolls back the user and credential. | Code inspection of `setup-owner.ts`, two-connection race and rollback in `credentials.test.ts` |
| Credentials | Asynchronous scrypt profile 1 uses independent random salts. Verification checks stored parameters and lengths, derives a dummy key for unknown users and compares valid keys with `timingSafeEqual`. | `credentials.ts`, `credentials.test.ts`, `auth.test.ts` |
| 1.3 · Session lifecycle | Login rechecks the credential before issuing a random token. Only the digest is stored. Rotation, eight-hour expiry, restart, logout, deactivation, password replacement and explicit revocation have regression coverage. | `sessions.ts`, `auth.test.ts`, `admin.test.ts` |
| Request protection | Auth and admin writes require the matching Origin. Production uses a host-only Secure, HttpOnly, SameSite=Strict cookie. The explicit HTTP exception checks both loopback peer and Host. Login failures are generic. | Fastify injection tests in `auth.test.ts` and `admin.test.ts`, Vite Host preservation by inspection |
| 1.4 · Shell and demo | The account shell resolves identity on startup and rechecks on focus, restoration and every 30 visible seconds. The public demo uses separate synthetic data and preferences. The signed-in host can reach the session endpoint while sandboxed widgets cannot. | `tests/auth.spec.ts`, `tests/feasibility.spec.ts`, widget regressions |
| 1.5 · Preferences | Language and locale resolve independently from saved values, browser, instance and fallback. Omission preserves a value and null restores automatic resolution. Settings survive login and restart and remain scoped to the current account. | `packages/i18n/tests/i18n.test.ts`, `auth.test.ts`, `tests/auth.spec.ts` |
| 1.6a · Administration | The API checks live active ownership and checks again inside write transactions after hashing. SQLite protects the owner group and last active member. Each effective administrative change and its ID-only audit entry commit together. Failed and unchanged operations create no audit entries. | `home.ts`, `admin.ts`, owner-removal race, failed audit insertion and rollback in `admin.test.ts` |
| 1.6b · Administration UI | Navigation follows the profile. Authorization remains on the server. Loss of access clears the directory and dialog secrets. Both locales, keyboard interaction, narrow layout and membership changes are covered. | `tests/admin.spec.ts` |

## Defects found and corrected

**Missing self-service password change.** The only replacement path was
an owner reset. Any signed-in user can now choose **Change password** or
**Cambia password**. The browser checks confirmation and sends only the
current and new passwords to `POST /api/auth/password`. The server derives
the target from the session, rejects extra fields and checks the expected
account header when supplied. Current-password verification is limited to
five attempts per account per fixed minute and shares the two in-flight
checks with login.

After asynchronous verification and hashing, a transaction revalidates the
same session. A concurrent reset or revocation blocks the write. Updating
the credential fires the existing trigger that deletes all sessions for
that user. A failure rolls both changes back. Success clears the cookie,
returns 204 and takes the browser to sign-in. Self-service changes are
distinct from administrative resets and produce no admin audit entry.

**Login lockout after an accepted rename.** Before correction, a synthetic
16,400-character username returned 204 on rename and 413 on login. Setup
also lacked the API's username validation. The common contract now limits
each newly assigned credential field to 16 KiB as a UTF-8 JSON string,
rejects embedded line breaks that single-line controls cannot reproduce
and rejects NUL in usernames. Login and self-service accept 33 KiB for
two fields and JSON overhead. Tests cover oversized and multibyte names,
the accepted boundary, invalid bootstrap and successful login after
rejected changes. Existing stored values are untouched.

**Complexity.** The two dialogs share password input cleanup and visibility
controls. Login and password change share the request path, retry timer and
server throttling logic. The existing session trigger handles revocation.
No migrations, dependencies, new authentication mechanisms or generic
authorization layers were needed.

## Verification results

The final local `npm run check` exited 0 with Node 24.24.0 and npm 11.21.3.

| Stage | Actual result |
|---|---|
| Biome | Passed on 122 files |
| Strict TypeScript | All five invocations passed |
| Vitest | 325 tests passed across 16 files |
| Workspace build | Passed, including server, web and widgets |
| Playwright | 40 tests passed in Chromium against the built app |

Seven new Vitest cases cover credential boundaries, setup, session and
Origin checks, non-owner changes across sessions, revocation during hashing,
transaction rollback and throttling. The new browser case covers both
languages, cancellation and clearing, mismatch, incorrect current password,
sign-out and fresh login. The first full run had 39 browser passes and one
ambiguous test selector matching the dialog and page headings. Scoping
that assertion to the level-one heading resolved it on the full rerun.

## Remaining limitations

- Rate limits are process-local and reset on restart. Clients behind a
  reverse proxy share a login bucket. TLS termination and trusted Host
  forwarding remain operator responsibilities.
- The last-active-owner rule protects membership and activation. It cannot
  ensure someone knows the password. An existing owner without credentials
  blocks bootstrap. There is no operator recovery command. Legacy values
  outside the supported input limits may require another owner's help.
- A visible stale tab can retain a previous display until the next identity
  check or denied request. Authorization is checked on the server for each
  administration request. The public synthetic demo remains writable.
- Verification was local. It did not exercise a production TLS proxy, a
  physical terminal echo test, hosted CI or a real document import.

## Deferred work and conditions

| Phase | Evidence required |
|---|---|
| Remaining Phase 1, before admitting snapshots | Register private copies, check integrity and schema compatibility, preserve business DDL and SQLite version markers, reject reserved collisions and enforce the metadata policy on every connection including reopen and recovery. Fail closed if policy installation fails. Test indirect view and trigger access and rollback. |
| Remaining Phase 1, before granting access | Implement default-deny admission by stable ID. Keep transferred documents closed pending review. Register two same-schema documents and prove a user admitted to one cannot discover or query the other by changing URLs. Exercise expired sessions and widget isolation on document routes. Add the planned nightly checks. |
| Phase 2 | Implement effective page, row and field rules, denial precedence, in-flight revocation checks, transactional commands and separate tests for audited owner recovery or override. |
| Phase 6 | Rehearse operator recovery, upgrades, rollback and identity remapping on transfer. Verify secure deployment and offline release behavior. |
| 1.0 | External identity binding and OIDC remain deferred under §14. |
