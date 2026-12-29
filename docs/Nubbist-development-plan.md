# Nubbist
## Product, architecture and implementation plan

**Planning baseline · 29 December 2026 · Phase 0 complete · Three feasibility checks verified**

Nubbist lets a small organization turn an existing SQLite database into a multi-user web application. A designer selects tables and views, generates a working interface, links widgets and configures access. Staff work in a spreadsheet-style grid or submit complete forms. A database specialist can continue to maintain the business schema with ordinary SQLite tools.

**The MVP is successful when** a designer can build the training application in §2 without writing application code, two users can work concurrently under different permissions, and an administrator can transfer the document to a second installation and review its access rules before opening it.

### Reading guide

- Sections 1–3 define the scope, reference application and architecture.
- Sections 4–7 specify storage, entities, interface generation and the plugin contract.
- Sections 8–11 specify permissions, formulas, transactions, deployment, continuous integration and versioning.
- Sections 12–13 define the implementation phases and MVP release tests.
- Section 14 compares MVP, 1.0 and 1.1 assignments and lists proposals awaiting a decision.

## 1. Scope and simplicity review

One instance serves one organization, many users, arbitrary groups and many documents. A document is one application backed by one SQLite file. The installation runs as one service on one host. The server serves the web application and all approved widget assets locally. There is no mandatory Internet connection, external identity service, second database engine, Redis, Python runtime or separate job runner.

| Design question | Decision for the MVP | Consequence |
|---|---|---|
| Who owns the schema? | SQLite owns business tables, keys, constraints, indexes, views and triggers. Nubbist adds reserved metadata tables. | Preserve business DDL and data on import. Adding metadata changes the managed file. |
| Where do defaults live? | One reusable entity per registered table or view. | Widgets override presentation locally. Validation and permissions stay authoritative across widgets. |
| How are pages built? | The generator and visual designer produce the same editable definitions. | No separate generated-page renderer or generated source tree. |
| Are official widgets special? | All application and field widgets use public plugin contracts. | Only the deployment bundle distinguishes official packages. |
| How are widget plugins isolated? | One sandboxed iframe per application widget. Approved field ES modules share its context. | No iframe per cell, rendering language or message per paint. Field plugins must be trusted within their host. |
| How does data change? | One server transaction service for forms, inline edits, paste, actions and SDK calls. | Every path enforces the same policy and data invariants. |
| How is access assigned? | Administrators manage access. Designers build assigned applications. Users work with authorized data (§8). | Opening a document alone grants no data access. |
| How are calculations expressed? | SQLite owns database-wide calculations and constraints. Restricted TypeScript-style expressions handle display, defaults, same-record assignments and validation, including authorized lookups and draft totals. | No spreadsheet recalculation engine and no unrestricted formula scripts. |
| What can users localize? | Ship the Nubbist interface in English and Italian. Each user chooses a language and regional format independently. | Document text has one authored version. Defer document translation to §14. |
| How much automation? | Named actions, bounded assignments before save and refresh after commit. | Workflows, schedules, notifications and external calls can wait. |

**MVP boundary.** Use the training register in §2 to test the complete workflow. Limit editing to one child level, page layout to one responsive grid, authentication to local accounts and automation to named actions, same-row assignments and UI reactions. Reuse the same renderer for preview and runtime, the same authorized query service for reads and a single command service for writes. Test grid and plugin viability in Phase 0 before building the designer.

**MVP scope test.** Include a feature when it enables a §2 journey, protects data integrity, confidentiality or portability, or proves an architectural choice that would be expensive to reverse. Keep demonstrations small and give them a specific exit test. Record other ideas in §14 without making them release requirements.

## 2. Reference application and user journeys

Use a **training register** as a permanent example and acceptance fixture. This SQL describes the externally authored business schema. Nubbist must be able to use it unchanged.

```sql
CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  full_name TEXT NOT NULL,
  private_notes TEXT
);
CREATE TABLE courses (
  id INTEGER PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  CHECK (ends_on >= starts_on)
);
CREATE TABLE enrolments (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  PRIMARY KEY (course_id, employee_id)
);
CREATE TABLE department_managers (
  user_id TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  PRIMARY KEY (user_id, department_id)
);
```

Use canonical ISO dates and validate calendar dates at the application boundary. The SQL comparison relies on canonical formatting. The manager mapping contains stable Nubbist user IDs. Only authorized administrators can change it.

1. **Administrator.** Create local users and groups, import a consistent database snapshot, inspect the schema, approve packages and grant access.
2. **Designer.** Select courses, employees and enrolments. Generate a course grid, detail card, actions and form. Select employee names as reference labels. Add an embedded enrolment editor and configure a positive duration field. Show saved participant minutes on the course card and a live draft total in the form (§9). Highlight enrolments above 480 minutes and emphasize the duration field (§5).
3. **Operator.** Select a course to update the linked card and related roster. Choose *New course*, complete the draft and add participants. Cancel leaves zero rows. Save commits the entire course or returns errors against the relevant fields and lines.
4. **Manager.** See courses in assigned departments. Use a shared department filter for courses and employees. Search course titles and sort by start date. Read only the explicitly authorized fields and related rows. Viewing a course confers no implicit access to private employee notes.
5. **Plugin author.** Build the independent Training duration field plugin (§7). After administrator approval, demonstrate it in the table, card and form, including editing and paste. Neither Core nor the three application widgets need source changes.

## 3. Architecture and stack

```text
Browser
  Administration | Schema inspector | Designer | Runtime
                          Shared page host
                layout / links / drafts / SDK bridge
                 ├── Table iframe  → field ES modules
                 ├── Card iframe   → field ES modules
                 ├── Form iframe   → field ES modules
                 └── Other approved application iframes
                              │
                  HTTPS JSON requests + SSE
                              │
Nubbist server — one TypeScript service
  Session and home directory → document admission
  Design and policy services → validated configuration
  Query service              → authorized results and formula lookups
  Transaction service        → entity rules, validation, writes, audit, safe errors
  Package registry           → approved static assets
  SQLite adapter             → bounded database work
                ├── home.sqlite
                └── documents/<document-id>.sqlite
```

The host owns selection routing and draft sessions. Plugins own rendering and interactions. The server owns authorization, validation and commit. Data flow always passes through the server. An SDK call requests an operation. The server verifies permission independently.

| Area | Proposed choice |
|---|---|
| Language and runtime | Strict TypeScript, supported Node.js LTS, npm workspaces |
| Server | Fastify, static web assets, cookie handling and rate limiting |
| SQLite | Built-in `node:sqlite` behind a small adapter. Phase 0 tested integers, transactions and authorizer feasibility. Phase 1 enforces metadata protection on every relevant connection. |
| Web shell | React, Vite and Mantine. Use React state initially. |
| Internationalization (i18n) | `i18next` for messages and plurals, `react-i18next` for React components, bundled JSON catalogs and native `Intl` formatters |
| Layout and grid | Host CSS Grid with 12 columns. Glide Data Grid stays behind the public `@nubbist/table` library. Reassess the need for a layout library during Phase 4 designer work. |
| Contracts and formulas | Zod for developer-authored request schemas, jsep with `@jsep-plugin/object`, explicit syntax checks, a typed function registry and a bounded interpreter shared by client and server |
| Communication | JSON over HTTP, Server-Sent Events (SSE) for invalidation, MessageChannel for widget sessions |
| Tests | Vitest, real temporary SQLite files, Playwright with independent browser sessions and axe-core |
| Continuous integration | GitHub Actions, shared npm scripts, Biome, TypeScript and Dependabot (§11) |

Keep the runtime pinned and dependencies locked. Review versions and licenses after the prototype. Keep packages out of Core until required. Introduce a query cache library only if the basic page cache becomes hard to maintain. No ORM, independent formula service or custom virtual machine.

```text
.github/workflows/       ci.yml, nightly.yml and release.yml
apps/server/             HTTP, auth, policy, SQLite, queries, writes, metadata
apps/web/                admin, inspector, designer, runtime, widget host
packages/contracts/      versioned messages, value types, built-in codecs, request validation
packages/i18n/           language selection, shared catalogs, formatting and input helpers
packages/expressions/    parser, type checks, registry, field bindings, interpreter and SQL predicates
packages/widget-sdk/     application bridge, typed ports, query controls, style resolver, field API and loader
packages/table/          reusable grid and experimental row model for application widgets
widgets/application/     table, tree-table (official example), card, form, markdown, buttons, filters
widgets/field/           independent field packages
migrations/              separate home and document metadata migrations
examples/training/       business schema, sample data and expected permissions
tests/                   integration, browser, performance and portability tests
docs/                    operator, designer, developer and SDK guides
```

Enforce imports in CI. Plugins may depend on the public SDK, optional public libraries such as `@nubbist/table` and their own libraries. Core must load widgets through manifests. The generator can refer to default package IDs through a template, without importing their implementations.

### Application internationalization in the MVP

**Scope.** Ship English (`en`) and Italian (`it`) for sign-in, administration, the designer, runtime controls and all official application and field widgets. Include dialogs, confirmations, empty states, tooltips, accessible names, validation and recovery messages. A user can choose *Save* or *Salva* in the same form. Both see the same designer-authored field label, help text and custom correction.

**Catalogs.** Keep common controls and public errors in `packages/i18n/locales/{en,it}/`, shell and designer messages in `apps/web/locales/{en,it}/` and widget messages in each package’s own `locales/` directory. Namespace keys by component or package. Translate complete sentences with named parameters and plural forms, including zero, one and many results. Bundle catalogs with the approved assets for offline use. Resolve missing translations from English. A third-party package can add languages independently through the public SDK.

**Preferences.** Use BCP 47 tags. Check the saved user preference first, then browser preferences and the instance default. Fall back to English if none is supported. Match a regional tag such as `it-IT` to `it` when selecting messages. Before login, skip the user preference. For regional formatting, use the saved locale, then a supported browser locale, then the instance default locale, with `en-US` as the final fallback. Offer independent profile controls for both settings. An English interface can display Italian dates and numbers. Set the page and widget language for assistive technology.

**Document boundary.** Keep a single authored version of titles, field labels, descriptions, choice labels, action captions and custom messages. Keep Markdown, record content and user-entered values as authored. Once a generated label is saved, changing language or reopening the designer must leave it intact. Use the document’s business time zone for instants and calendar calculations. Language and region never override that zone or change formula syntax, function names, identifiers, permissions or query semantics.

## 4. Storage, ownership and portability

### Home database

Keep users, local credentials, sessions, groups, group memberships, document registry, admission and management grants, package approvals, instance settings and administrative audit entries in `home.sqlite`. Identify users, groups and documents by stable IDs. Names can change. Membership is many-to-many. The protected `owner` group administers the instance. Prevent accidental removal of its last active member.

Store optional profile preferences `language` and `locale` with each user in `home.sqlite`, and the corresponding defaults with the instance settings. Exclude these preferences from document exports. Keep the document time zone with the document.

### Document database

Keep application data and application-specific behavior together. A suggested small schema uses relational rows for objects with their own identity and versioned JSON for nested configuration.

| Reserved table | Contents |
|---|---|
| `_nubbist_settings` | Document identity, metadata format, design revision, schema fingerprint, business time zone and NULL display and text-clearing defaults |
| `_nubbist_entities` | Source binding, field types and storage mappings, relationships, defaults, field appearance and NULL settings, display formulas, conditional styles, assignment rules, validators and friendly constraint messages |
| `_nubbist_pages` | Page navigation including `showInNavigation`, layout by instance ID, page and widget appearance, field selection, widget settings, typed links and page options |
| `_nubbist_forms` | Reusable form definitions, child bindings, sections and submission requirements |
| `_nubbist_actions` | Named actions, parameters, preconditions and allowed operations |
| `_nubbist_rules` | Subject, resource, fields, operation, predicate and effect |
| `_nubbist_packages` | Versioned package manifests, digests and embedded application-specific assets |
| `_nubbist_audit` | Transaction ID, actor, time, operation, target and permitted change details |

Treat the form definition as shared data. The form plugin edits drafts and renders layouts. Server validation reads the stored requirements independently. Do not copy rules into every widget. Reject reserved-name collisions in ordinary imports. Keep metadata out of the regular data API, including indirect access from business views and triggers. Version metadata internally without replacing the application's SQLite version markers.

### Import and schema maintenance

1. An administrator supplies a consistent snapshot. Work on a private managed copy. Keep the original unchanged. Check integrity, foreign keys, schema compatibility and limits before registration. Disable native SQLite extension loading, restrict functions and use defensive settings. The MVP assumes administrator-reviewed schemas.
2. Inspect `sqlite_schema`, `table_list`, `table_xinfo`, foreign keys and indexes. Record declared column types, SQLite affinity, STRICT mode, nullability and generated columns. Inspect actual storage classes on read and during compatibility analysis (§5). Support ordinary and STRICT tables. Require explicit mappings for untyped columns and STRICT ANY fields. Never convert an imported table to STRICT automatically. Report unsupported objects and ambiguous relationships. Confirm business views, triggers and cascade effects before enabling them.
3. Allow writes only to ordinary tables with reliable declared, unique, non-null identities. Support integer, text and composite keys. Views, keyless tables and unsupported structures start read-only. Exclude hidden columns and prevent writes to generated columns. Preserve SQLite defaults by distinguishing an omitted value from explicit NULL.
4. Represent keys by column name and type in declared key order. Preserve large integers losslessly across JSON. Treat primary keys as immutable once inserted. Never use row position, display label or an incidental rowid to identify records.
5. For external schema changes, close the document and preserve a consistent copy with external tools. After migration, compare the schema, review bindings, rerun integrity checks and verify relationship-based permissions. Block affected routes until unresolved mappings are repaired. Show new and remapped fields to the administrator with their proposed access changes. Keep those fields private until approved under §8. Editing a page cannot approve them. Avoid concurrent unmanaged writers in the MVP.

### Local document import and export

A complete document export includes unrestricted data and policy definitions. Permit it only to explicitly trusted administrators. Produce a consistent SQLite file for transfer. Never copy a live main file in isolation. Pin widget package versions and include required widget assets for a portable export. For optional server extensions (§14), export only dependency metadata. Keep their executables and installation approvals outside the document. Installation trust, sessions and passwords stay outside the file.

On import into another installation, bind identities explicitly. Review user references in business tables too. Quarantine unresolved policy bindings, including denies, and disable unapproved executable packages. Never silently match by username. Imported applications start closed until reviewed.

## 5. Entity definitions and automatic UI generation

An **entity** supplies reusable application metadata for one existing source. SQLite remains the authority for physical columns, keys and constraints. A field definition adds a semantic type, appearance (label, optional icon and help text as defined in §6), formatting, display and edit plugin IDs, reference label, optional defaults, same-row assignments and application validators. Configure the entity rules in §9 once for every write route. An entity also declares its title fields, default order, default form, card settings and actions.

Use inferred defaults until the designer configures the entity. A widget may override the field plugin or its input settings. Keep labels, help and conditional rules on the entity. An override may further restrict editing. It cannot grant access, suppress required server validation or turn a generated column into a writable one.

Designers can add a read-only calculated field to an entity and reuse it across widgets. Store each formula with its owning entity, form, widget instance or action in the document. Bind entity, relationship and field names to stable metadata IDs when saving the design. Recheck bindings after import or schema changes. Flag broken references before publication and block affected writes until required checks work again.

**Generate a first application.** Let the designer select sources, review inferred labels, identities and foreign keys, and preview the result. Generate pages, configured table and card instances, linked selections, reference pickers, named CRUD actions and reusable create/edit forms where supported. Generate read-only pages for views. Suggest junction tables and child editors for confirmation. Suggest Reference for a declared foreign key. Suggest Reference List for an existing junction with two confirmed foreign keys, a unique source–target pair and no additional business values to enter. Map every component of a composite key. Require designer confirmation for ambiguous relationships. A junction with extra business fields, such as `enrolments.minutes`, needs a child editor. Offer a read-only list summary in that case. See §7 for both field plugins.

Generate the initial application once and give each object a stable ID. From then on the designer edits the saved definitions. Review schema changes separately under §4 and repair bindings explicitly. Generation and design changes never publish access grants or alter business DDL.

### Field types and storage conversion in the MVP

**Changing presentation or interpretation never rewrites business data or alters SQLite structure.** Keep three decisions separate in the designer.

| Layer | Authority | Example |
|---|---|---|
| Physical storage | Existing SQLite schema and stored values, shown read-only | `enrolments.minutes` is an INTEGER with a positive-value check |
| Semantic field | One mapping per entity field in `_nubbist_entities` | `durationSeconds` represents an elapsed duration in whole seconds |
| Presentation | Compatible field plugin, with optional per-widget settings | A table shows 08:30 and a form accepts hours and minutes |

**Regional display and input.** Field widgets use the shared helpers through the SDK. Respect explicit field formats and units first. Use `Intl.NumberFormat`, `Intl.DateTimeFormat` and `Intl.RelativeTimeFormat` for display, and localized Boolean labels. Keep date-only values independent of time zones. Use separate tested parsers for input. Apply the same parser to grid edits, open editors, forms, filters and pasted cell text. Decode the clipboard structure before parsing individual values. Preserve exact integers and decimals. If the expected format cannot resolve an ambiguous entry, retain the text and show a localized example. Never guess a second locale.

| Semantic value | Example with `en-US` | Example with `it-IT` |
|---|---|---|
| Number `12345.56` | 12,345.56 | 12.345,56 |
| Date `2026-12-27` | 12/27/2026 | 27/12/2026 |
| Percentage `0.125` | 12.5% | 12,5% |

Pass canonical typed values to the API, formulas and storage codecs. Follow §10 for MVP CSV and §14 for configurable export modes. For example, entering `1234,56` with Italian regional settings produces the same number as `1234.56` with US settings. A change of locale must never reinterpret an unfinished edit. Retain its original parsing rules until commit or cancellation.

A **codec** is the pair of functions that converts between stored and semantic values. Decode on read and encode on write. Field widgets format semantic values for display and parse user input back into semantic values. A widget can change the presentation but cannot override the entity’s storage mapping. Keep codecs in the shared TypeScript contracts package. The browser may preview conversion. The server independently validates and encodes every write.

**Built-in mappings.** Suggest a mapping from the schema and let the designer confirm the intended meaning. The declared type alone cannot distinguish a count from a duration or currency amount. Support the following core representations first.

| Semantic field | SQLite representation | Conversion rule |
|---|---|---|
| Text, multiline text, URL, email | TEXT | Preserve text and leading zeros. Validate the selected meaning separately. |
| Integer and number | INTEGER or REAL | Preserve signed 64-bit integers losslessly. Reject unsafe narrowing and non-finite numbers. Use REAL for approximate values. |
| Currency, exact decimal and percentage | Scaled INTEGER | Declare scale and unit. Use exact arithmetic for scaled values and reject excess precision. Use a REAL fraction only for approximate percentages. |
| Boolean | INTEGER 0 or 1, or two explicitly mapped TEXT tokens | Reject other values. Keep NULL distinct from false. |
| Date, time and datetime | ISO TEXT, or Unix seconds for instants | Check calendar validity. Keep date-only values independent of time zones. Require an explicit time convention for instants. |
| Duration | INTEGER minutes or seconds | Expose whole seconds. A minute-backed field rejects fractional minutes on write. |
| Choice and reference | Declared TEXT or INTEGER codes, or native foreign keys | Keep typed keys independent of labels. Preserve composite keys and use junctions for Reference Lists (§7). |
| JSON and binary | TEXT for JSON, BLOB for bytes | Validate JSON when configured. Preserve unknown binary content read-only until a compatible editor exists. |

**Worked mapping.** The field ID makes the semantic unit explicit even though the business column retains its original name.

```json
{
  "id": "durationSeconds",
  "column": "minutes",
  "type": "duration",
  "storage": { "codec": "durationMinutes", "unit": "minutes" },
  "display": { "widget": "org.nubbist.field.duration", "format": "HH:MM" }
}
```

| Operation | Input | Result |
|---|---|---|
| Decode from SQLite | 510 minutes | 30,600 seconds |
| Format for display | 30,600 seconds | 08:30 |
| Parse an edit | 09:15 | 33,300 seconds |
| Encode for SQLite | 33,300 seconds | 555 minutes |
| Reject an inexact edit | 33,301 seconds | Validation error, stored value unchanged |

The shared contract handles non-NULL inputs.

```ts
interface FieldCodec<Storage, Value> {
  decode(stored: Storage): Value
  encode(value: Value): Storage
}
```

Return a typed conversion error on invalid input, overflow or precision loss. Handle NULL and omission before conversion. After applying the defaults and authorized assignments in §9, an omitted insert field keeps its SQLite default. An omitted update field remains unchanged. Never re-encode untouched columns as a side effect of another edit.

### NULL, empty text and omitted fields in the MVP

A **NULL** means the field has no value. A designer can change how it looks without changing the stored data. Use the same rules in generated pages, custom widgets, formulas and server commands.

| Example input for an authorized field | Insert | Update |
|---|---|---|
| `{}` | Omit the column so SQLite applies its default, or NULL if none exists and the column allows it | Keep the stored value |
| `{"private_notes": null}` | Store NULL if permitted, even when a default exists | Clear the field to NULL if permitted |
| `{"private_notes": ""}` | Store empty text if permitted | Replace the previous value with empty text |
| `{"private_notes": " "}` | Preserve the space if permitted | Preserve the space if permitted |

These examples show changes after the application defaults and assignments in §9. An editor must track whether its field was touched. Opening and closing an untouched editor preserves omission. A user can deliberately clear a suggested default. On insert, *Use database default* explicitly skips the application default and removes the field from the submitted changes where permitted. Track this choice separately from the value. It cannot suppress a mandatory trigger. On an update, reverting an edit restores the original value. Never reapply a create default to an existing NULL. Zero, false and a complete empty list `[]` are values in their own right. An unreadable field is absent from the authorized projection and cannot be tested as NULL.

| Setting | Meaning |
|---|---|
| `nullable` | Read-only schema information. Infer from `NOT NULL`, the actual primary key definition and table mode. Treat generated identities as server-managed. Check other constraints on write. |
| `required` | Require a non-NULL effective value. A database default can satisfy this check. Designers can tighten the schema requirement. Zero and false qualify. |
| `nonblank` | For text, require a value with at least one character after trimming whitespace. Validate without altering the input. Empty text can satisfy `required` alone. |
| `emptyTextBehavior` | On deliberately clearing a text editor, use `null` or `emptyString`. Default to `null` where allowed and `emptyString` otherwise. An explicit typed value always retains its meaning. |
| `nullDisplay` | Use a muted dash by default. Allow a blank, literal `NULL` or custom placeholder. Always expose an accessible “No value” label. |

Store defaults for the last two settings in the document and allow entity fields to override them. A widget instance may override only `nullDisplay`. Validate configurations against the field type and constraints. A display change never rewrites data. Changing the clearing policy affects future edits only. Use a minimum count for a required collection.

### Mixed values in existing SQLite tables

**Read existing values tolerantly, validate new writes strictly and preserve untouched values.** Inspect the actual SQLite storage class before coercion. Decode each authorized cell independently. An incompatible value should not make unrelated fields, rows or tables unusable. SQLite affinity can already have changed the original input. Preserve the value and storage class actually stored.

| State | Meaning | Example for a whole-minute duration |
|---|---|---|
| `valid` | Decoded semantic value | INTEGER 510 becomes 30,600 seconds |
| `null` | SQLite NULL, distinct from an omitted input | A missing optional duration |
| `invalid` | Stored value incompatible with the configured mapping | TEXT “N/A”, an empty string, REAL 12.5 or a BLOB |
| `error` | A calculation or processing operation failed | Arithmetic on an invalid duration or an overflow |

Authorization precedes diagnostics. Omit inaccessible values and their status from client results. An invalid storage value must never become zero, false or NULL by default. For example, an INTEGER 2 is invalid for a Boolean mapping that accepts only 0 and 1, even in a STRICT table. A NULL is still subject to nullability and required-field checks.

**Compatibility preview.** Show the physical definition, selected mapping and authorized examples of stored and displayed values. Offer an on-demand scan with separate valid, NULL and incompatible counts. Label partial scans and restrict samples, totals and error details to permitted data. Warn about incompatible values before activation. A designer can activate a safe mapping despite legacy exceptions. A complete clean scan is optional.

Before activation, verify the codec’s round-trip behavior for supported inputs and revalidate dependent policies, formulas, validators, filters and labels. From 1.1 onward, revalidate saved import profiles too. Keep the prior mapping if a required dependency cannot be evaluated safely. Reject unsafe mappings of record identities or relationship keys. Invalidate stale diagnostics after schema or mapping changes. Validate each subsequent write independently of any earlier scan.

**Shared semantics.** Formulas, references, queries, validation, drafts, clipboard conversion, data exchange and APIs all use the entity’s documented semantic type and unit. Translate operations to SQLite only when the conversion preserves their meaning. For example, sum minute values exactly and convert the result to seconds once. If a required authorization predicate cannot be translated safely, reject the mapping. Never filter a single loaded page as a substitute for the full query.

### Conditional record and field styles in the MVP

Store ordered rules on the entity in `_nubbist_entities`. A record rule styles a row, card or form section. A field rule styles one field in that record. Apply the same rules in each widget. Child records use the rules of their own entity.

**Designer workflow.** Choose the record or a field, enter a Boolean condition on the current record and select its appearance. Preview against an authorized example. For a draft, use that row’s proposed values (§9).

**Style choices.** Offer background color, text color and bold using the shared palette. Warn about low contrast and pair meaningful colors with text or another visible cue. Preserve keyboard focus, selection and error messages. Exclude arbitrary CSS.

| Example in the training register | Condition | Effect |
|---|---|---|
| Enrolment record | `record.durationSeconds > 8 * 3600` | Tint the row or card amber |
| Enrolment field `durationSeconds` | `record.durationSeconds > 8 * 3600` | Show the duration in bold and retain the record background |

**Precedence.** Apply these four layers in order. Within each scope use the first matching rule as a whole. A field rule changes only the properties it specifies.

1. Application theme
2. Entity record rule
3. Entity field rule
4. System states for selection, focus and validation errors (§6)

For a 510-minute enrolment the record rule gives the whole row an amber background and the field rule makes the duration bold. The duration keeps the amber background. At 480 minutes neither rule applies.

**Stored rules for the enrolment entity**

```json
{
  "conditionalStyles": [
    {
      "id": "long-enrolment",
      "name": "Over eight hours",
      "target": "record",
      "condition": "record.durationSeconds > 8 * 3600",
      "style": { "backgroundColor": "warningSurface" },
      "enabled": true
    },
    {
      "id": "long-duration",
      "name": "Emphasize duration",
      "target": "field",
      "field": "durationSeconds",
      "condition": "record.durationSeconds > 8 * 3600",
      "style": { "bold": true },
      "enabled": true
    }
  ]
}
```

## 6. User interfaces and linking

| Surface | User tasks |
|---|---|
| Launcher and administration | Open admitted documents, manage users, groups, registrations, document transfers and approved packages |
| Schema inspector | Inspect tables, keys, views and relationships without editing database structure |
| Application designer | Configure navigation, page layouts, entities, widgets, fields, forms, actions and links. Preview and save changes. |
| Access editor | Configure policies separately, inspect effective access and test representative subjects |
| Runtime | Navigate authorized pages, search, sort, filter, select, edit and submit records |

Use distinct routes and hide unavailable tools entirely. Check permissions again on direct URL and API access. Share the page renderer between preview and runtime. Preview must not grant access to data the designer cannot read. Save design changes atomically with a revision precondition. A stale designer must reload or reconcile changes.

### Nubbist logo and favicon

Use a solid aubergine N with softly rounded corners on ivory. A straight red crossbow bolt (`#C42D46`) crosses the letter from lower left to upper right at about 22° above horizontal. Keep the N’s diagonal intact behind the bolt. A thin ivory gap separates the shaft from the letter. The split tail and triangular point distinguish the bolt from a curved growth arrow. Its upward direction represents improvement. Center the aubergine **Nubbist** wordmark below the symbol in the full logo.

Use the symbol alone on a rounded ivory tile for the favicon. Preserve the N’s outline and proportions at every size. Use the slightly shorter, proportionally thicker bolt from `favicon.svg` and supply `favicon.ico` at 16, 32, 48, 64, 128 and 256 px. Serve both files locally.

### Default colors and feedback in the MVP

Use aubergine for primary buttons such as *New*, *Save* and *Submit*. Use cherry for navigation and selection, ivory for the surrounding application and neutral surfaces for data cells. Reserve coral and honey for accents. A brand color alone never signals a problem.

Define shared CSS custom properties by purpose. Keep action, focus and feedback colors independent of branding, even where defaults coincide.

```css
:root {
  --brand-primary: #B52D42;
  --brand-accent: #FF7568;
  --brand-ink: #301D29;
  --brand-ivory: #FFF8F4;
  --brand-honey: #F3BD66;

  --action-primary: #301D29;
  --action-on-solid: #FFFFFF;
  --selection-bg: #FCE8EB;
  --selection-border: #B52D42;
  --focus-ring: #2563B8;

  --error-fg: #B21C1A;
  --error-bg: #FFF0EE;
  --danger-action: #C5221F;
  --warning-fg: #925200;
  --warning-bg: #FFF2D8;
  --success-fg: #18794E;
  --success-bg: #E8F5ED;
  --info-fg: #2563B8;
  --info-bg: #EDF4FF;
}
```

**Errors describe the current state.** Keep the authorized input visible and explain how to correct it (§10). For example, when a user enters `00:00` for a positive duration, show “Enter a duration greater than zero.” Localize system messages and confirmations through §3.

| Surface | Required behavior |
|---|---|
| Form | Use a red border, pale error background, circled exclamation icon and inline correction. Mark the input with `aria-invalid` and associate the message using `aria-describedby`. Link to the input from the submission summary. |
| Grid | Keep a persistent error icon and tint in the affected cell. On focus, expose its row, column and correction in a visible status area and to assistive technology. Provide the same information for Canvas and DOM cells without requiring hover. |
| Selection and focus | Outline the selection in cherry. Use a separate blue keyboard focus ring with a contrasting gap. In a selected invalid cell, retain the error tint and icon inside the selection outline. Preserve all three cues over conditional formatting. |
| Other feedback | Pair an amber triangle, green check or blue information icon with explanatory text. A compatibility warning about an existing value follows §5. Designer-defined non-blocking validation warnings arrive in 1.0 (§14). |

### Destructive actions and confirmation

Use a trash icon with a clear label or accessible name for deletion. Separate it from routine toolbar actions. Reserve a solid red button with white text for the final destructive confirmation. Choose the safeguard from the operation’s effect, including when a shortcut or widget initiates it.

| Risk | Example | Behavior |
|---|---|---|
| Low | Remove a filter | Apply immediately. No data changes. |
| Moderate | Remove a reference from an unsaved draft | Allow reversal before Save. Explain that only the relationship is removed. Preserve the referenced record. |
| High | Delete one or more stored records | Identify the target and count, describe the consequences and require explicit confirmation before committing. For staged deletions, confirm once at Save. |
| Critical | Permanently delete a document | Show the document name and require the administrator to enter it before enabling *Delete document*. Distinguish permanent deletion from removing a registration. |

**Confirmation dialog.** For example, ask “Delete 12 enrolments?” and label the buttons *Cancel* and *Delete 12 enrolments*. Explain whether recovery is possible. Focus *Cancel* initially. Escape cancels without a write. Restore focus to the initiating control or a logical neighbor if it disappeared. If the affected selection changes, obtain a fresh confirmation. Report success only after commit.

The Delete key on a selected scalar clears that field under §7. Deleting a record requires a separate command. Removing a new, unsaved child simply discards that draft line.

### Page layout and navigation in the MVP

The page host arranges application widgets. Each widget controls its own content. For example, resizing the Courses table changes the space available to the grid. It preserves column settings, the selected course, links to the card and roster, filters and active drafts. Business relationships stay in SQLite and the reusable entity definitions.

**Designer workspace.** Use three panels and a compact toolbar. Keep design controls outside the widget iframes and hide them in runtime.

| Area | Designer tasks |
|---|---|
| Left panel | Create, rename, duplicate and reorder pages. Drag compatible installed widgets from the palette or add them by keyboard. |
| Central canvas | Select, move, resize, duplicate or remove a widget. Show grid lines and the proposed placement during edits. |
| Right panel | Edit page settings or the selected widget’s size, appearance, entity, fields, filters, links and actions. Build plugin options from the manifest. Keep access rules in the separate access editor. |
| Toolbar | Preview desktop or mobile. Save the design draft or discard it to restore the last saved revision. |

**Grid behavior.** Use 12 equal columns, configurable gaps and a vertical row unit. Snap positions and sizes to whole units. Drag a header or design handle to move an item, and use edges or corners to resize it. Provide equivalent keyboard commands and numeric property controls. Keep handles available in design mode even for a hidden header. Respect minimum sizes and optional maxima. Preview displaced items without overlap before committing a move to the design draft.

**Responsive behavior.** Save one arrangement per page. When space is insufficient, stack widgets at full width in reading order, top to bottom and then left to right within a row. Match keyboard traversal to this order. Tables scroll horizontally inside their own frames. Forms adapt their field layout and other widgets can use compact rendering. Returning to a wide screen restores the original arrangement. Use the same renderer in both previews and runtime.

### Page access and sidebar navigation in the MVP

The access editor controls who may open a page through the `view` operation in §8. The designer controls sidebar placement with one Boolean page property, `showInNavigation`. The MVP has no separate page visibility formula. Conditional widget visibility remains available inside an authorized page.

| Effective page access | Show in navigation | Sidebar | Direct link or permitted navigation action |
|---|---|---|---|
| Allowed | Yes | Listed | Opens the page |
| Allowed | No | Hidden | Opens the page |
| Denied | Either | Hidden | Access denied |

For example, list the Courses page in the sidebar and leave a Course details page unlisted. A user with access to both pages can open the details from a button or bookmark. The server independently checks the selected course and the requested action. Hide links and buttons that would lead to a denied page.

Configure page titles, optional icons, order, a default opening page and collapsible sidebar groups. Remove empty groups after filtering. At document launch, open the configured default if it is permitted and listed. Otherwise choose the first permitted listed page in sidebar order. When none qualify, show an empty state without disclosing restricted titles. An explicit authorized deep link can still open an unlisted page.

**Built-in templates.** Start from a blank page or a single widget, master–detail, explorer, data entry, filtered table or dashboard layout. A master–detail page can use eight columns for a table and four for its linked card. A dashboard uses installed packages and can start with filters, tables and cards. Offer chart slots once a compatible package is available. The official chart package has no assigned release. Templates and automatic generation produce ordinary editable page definitions.

### Titles, icons and help in the MVP

Give pages and widget instances a title, optional short icon text and optional plain-text description. Set the label, icon and help for each bound field once on its entity. Use the same field information in the table, card, filters and forms. A generated name supplies a missing title. Keep accessible text names even when a heading is hidden.

| Element | Example | Standard help placement |
|---|---|---|
| Page | 🎓 Training management | Below the page heading |
| Widget | 👥 Participants | At the top of the widget |
| Form or child form field | ⏱️ Duration | Below the control, separate from validation errors |
| Table column | ⏱️ Duration | One accessible help button in the header |
| Card or filter field | 🏢 Department | Beside the label |

**Example field appearance**

```json
{
  "appearance": {
    "title": "Duration",
    "icon": "⏱️",
    "description": "Enter hours and minutes, excluding breaks."
  }
}
```

Type or paste a short icon such as an emoji, or leave it empty. Render it as decorative text using local fonts. Keep labels readable if a glyph is missing. Keep icons and help out of business values, pasted text and export headers. Use the Markdown widget for rich instructions.

Associate help with its control. Support keyboard, pointer and touch access. Escape closes an open help popover and returns focus to its button. Show no help control for an empty description.

### Widget appearance and visibility

The host provides a standard frame with an accessible name. Use explicit width and height in grid units. Keep the assigned space when content changes and scroll inside the widget if needed. Each widget controls its own content, including table column widths and form field placement.

Use the restricted expression engine in §9 for optional visibility conditions. Bind named inputs to declared ports. For example, bind `selection.course` to the Courses table’s selected key and show its card when `selection.course !== null`. A condition can also use authorized record values. Reject dependency cycles. Hide the target on unavailable inputs or evaluation failure. Keep the allocated space while hidden so that neighboring widgets stay in place. Preserve unsaved work and apply the draft safeguards below before a change would replace it. Keep permission checks independent of visibility. Omit unauthorized widgets and their data from runtime.

### Layout storage and editing

Keep geometry separate from widget settings and links within `_nubbist_pages`. Each layout entry refers to an existing widget instance by stable ID. The following example places filters above the employee table and card, with buttons below.

```json
{
  "id": "employees",
  "appearance": {
    "title": "Employees",
    "icon": "👥",
    "description": "Select an employee to review their details."
  },
  "layout": {
    "columns": 12,
    "gap": 8,
    "widgets": [
      { "id": "filters",         "x": 0, "y": 0,  "w": 12, "h": 2 },
      { "id": "employees-table", "x": 0, "y": 2,  "w": 8,  "h": 10 },
      { "id": "employee-card",   "x": 8, "y": 2,  "w": 4,  "h": 10 },
      { "id": "buttons",         "x": 0, "y": 12, "w": 12, "h": 2 }
    ]
  }
}
```

Use zero-based `x` and `y`, positive spans `w` and `h`, and an optional `minW`, `minH`, `maxW` or `maxH` in grid units. The gap is in CSS pixels. Validate IDs, bounds, size constraints and collisions on save and import.

Give duplicates fresh IDs. Duplicating a page remaps its internal links and visibility bindings to the copies. Duplicating one widget copies its settings and leaves new connections for the designer to confirm. Show affected links and bindings before removal and block unresolved references at save. Duplication never copies business rows, live drafts or permission grants.

### Linking application widgets in the MVP

A SQLite foreign key describes a relationship between stored records. A widget link describes how a change in one widget affects another on the same page. One link connects a named output on a source widget to a compatible input on a target widget. These inputs and outputs are called **ports**. A designer can use the same relationship differently on different pages without changing the schema.

**Configure a link.** Select the destination widget and open its *Links* panel. Choose the desired input, a compatible source widget and its output. Nubbist suggests field mappings from entity definitions and SQLite foreign keys, including the direction of the relationship. Confirm ambiguous choices and map every component of a composite key. Choose how an empty selection behaves, preview the result and save. Ordinary users see the resulting behavior without design controls.

| Link type | Training example | Target behavior |
|---|---|---|
| Record selection | Courses → Course card | Display the selected course by key. The same key can enable the relevant course buttons. |
| Relational filter | Departments → Courses | Match `courses.department_id` to the selected department. In the reverse direction, a course’s department reference can select its department card. |
| Multiple selection | Departments → Employees | Include employees in any selected department. A list of composite keys matches complete tuples. |
| Structured filter | Filters → Courses and Employees | Map a single department picker to the permitted department field on each target. |
| Scalar value | Department selection → New course form | Initialize `department_id` when the form opens. A designer can make this value editable or locked. |
| Completion event | Course form → Courses | After commit, refresh and select the saved course if it still matches the active query. |

**Worked example.** Select a department to narrow the course list. Select a course to update its card, filter enrolments on `course_id` and supply the course key to `org.nubbist.buttons`. A separate date control can narrow the same course list. One output can feed several targets. Combine independent incoming filters with AND, keeping each multiple-choice selection together. Require a single source for each single-valued input or default field.

**Missing selections.** Default parent links to required. An empty required selection or key list yields no child records, clears the dependent card and disables actions that need the key. An explicitly optional filter with a cleared selection removes only that condition. All other restrictions remain. An invalid, inaccessible or broken binding blocks the affected operation even on an optional link. Never interpret a failed lookup as permission to show more records.

**Changing a selection.** If the change would replace an unsaved parent or child draft, pause it and offer *Save and switch*, *Discard and switch* or *Cancel*. For Save, switch only after the transaction commits. On failure, retain the draft and prior selection. Discard abandons the edits before switching. Cancel keeps both unchanged. Background refresh never silently replaces a draft. If a parent disappears, clear stale downstream selections and stop dependent writes until the draft is reconciled. A temporary draft identifier stays inside its form session.

**Completion events.** Keep MVP reactions finite. A successful save can refresh a target and select a committed key. Cancellation can close a form panel. Deletion can clear a selection. A refresh request can reload authorized data. Deliver events once per occurrence to active listeners. A failed or rolled-back write emits no success event. Event links cannot trigger arbitrary scripts or automatic writes.

**Page metadata.** Store links in the existing `_nubbist_pages` definition. Use stable page-local widget instance IDs, declared port names and stable field bindings. This example uses readable IDs for the department-to-courses link.

```json
{
  "links": [
    {
      "id": "department-courses",
      "source": { "widget": "departments", "port": "selectedRecord" },
      "target": { "widget": "courses", "port": "filter", "field": "department_id" },
      "required": true
    }
  ]
}
```

Validate links when saving, generating, importing or upgrading a page. Report missing ports, incompatible keys and ambiguous mappings. Reject cycles that would feed a selection, filter or value back into its source. Display the offending path in the panel. Keep completion events separate from continuously propagated values and prevent event loops.

### Search, sorting and filtering in the MVP

Give all data widgets the same query controls through the SDK. Designers choose which controls to show, which fields support each operation and whether users can change the default order and interactive filters. Store shared settings in the widget instance in `_nubbist_pages`. Keep user changes temporary in the MVP. A widget can expose only the controls it supports.

| Control | Behavior |
|---|---|
| Quick search | Narrow results to rows containing the text in any configured, authorized search field or reference label. Match partial text case-insensitively across all pages. Pause briefly after typing and ignore stale replies. Clearing search leaves other filters intact. |
| Spreadsheet Find | With grid focus, Ctrl+F highlights matches within the current result across pages. Enter and Shift+Enter move forward and back. Escape closes Find. Preserve the row set, filters and order. |
| Multi-column sort | Click a heading to sort or reverse it. Shift-click adds another key. Reorder priorities by dragging or keyboard. Compare typed numbers and dates by value and references by permitted display label. Order valid values first, incompatible values and calculation errors next, then NULLs. Reverse only the order of valid values for descending sorts. Append a stable unique tie-breaker where available. |
| Column filter | Search a paginated list of distinct allowed values, select several, select or clear all, list NULL and empty text separately and remove the column filter. Apply the other active conditions when listing choices. |
| Combining filters | Apply conditions on different fields together with AND. Match any selected value within a single field. Show removable chips for interactive filters. |

**Supported conditions.** Offer *Is NULL* and *Is not NULL* for scalar fields. For text, add *Is empty text*, *Is not empty text*, *Is blank* and *Is not blank*. Blank matches NULL or exactly `""`. Both empty-text tests require valid text. Whitespace counts as nonempty text. List emptiness uses membership count. Offer *Is valid*, *Is invalid* and *Has error* separately. Exclude invalid values and errors from both sides of each NULL or blank test. Search ignores NULL placeholders. Ordinary comparisons against a NULL field cannot select the row. Exclude incompatible values and errors from ordinary typed comparisons, including negated comparisons. Quick search may match the authorized visible text of an incompatible value. Never search hidden raw data. Text supports equality, contains, starts with and ends with. Numbers support equality, greater than, less than and inclusive ranges. Dates support before, after and inclusive ranges. Booleans support true and false. References support equality and membership by key. Reference lists support contains, contains any and contains all. Disable operations that the server cannot evaluate safely for a field, including unsupported calculated expressions.

### Scope and reset behavior

Combine the following layers with AND. An OR group applies only within its own layer. Authorization remains independent of the interface.

| Layer | Controlled by | Effect of resetting the target widget |
|---|---|---|
| Access rules | Server using the current user, groups and document rules | Always enforced |
| Fixed filters | Designer, per widget | Preserved |
| Linked filters | Current values from connected widgets | Preserved. A missing required parent gives no results. |
| Interactive filters, search and sort | User, within the designer’s permitted options | Restore configured defaults, falling back to the entity order |

Clearing user filters removes only the user’s conditions. Reset also restores default search and sort. A linked control can be changed at its source. Resetting that control restores its own defaults and refreshes the targets. If a selected record leaves the result, clear its selection and dependent widgets while preserving unsaved drafts.

**Training example.** Connect a department picker to `courses.department_id` and `employees.department_id`. Choosing Training updates both tables. Searching for “safety” in Courses narrows only that table. Clearing the search still shows only authorized courses in Training. Selecting a course limits the enrolment grid to that course even if the user resets the grid.

## 7. One registry, two plugin contracts

All official and third-party widgets are independently versioned packages. A manifest declares a unique ID, kind, package version, SDK version, static entry point, options, supported contexts and requested capabilities. Application packages declare ports and supported search, Find, sorting and filtering capabilities. Field packages declare value types and display/edit support. No package installation requires rebuilding Core.

### Application widgets

| Official MVP package | Responsibility |
|---|---|
| `org.nubbist.table` | Virtualized grid, keyboard navigation, selection, resizing, quick search, Find, multi-column sorting, filters, copy/paste, inline edits and field editors |
| `org.nubbist.tree-table` | **Official example.** Extend Table with expandable rows for a self-referencing table. Ship the example in the MVP and support general use in 1.0. |
| `org.nubbist.filters` | Configurable search, selectors, reference pickers, checkboxes, numeric and date ranges, and reset controls for one or more linked widgets |
| `org.nubbist.card` | Single authorized record, reusable layout, field renderers and edit action |
| `org.nubbist.form` | Create/edit drafts, sections, parent and child fields, validation errors, Save and Cancel |
| `org.nubbist.markdown` | Sanitized formatted instructions with optional safe value substitutions |
| `org.nubbist.buttons` | One or more ordered horizontal or vertical buttons, visibility, enablement, confirmations and named actions |

Run one sandboxed iframe per application widget instance. Establish a dedicated, versioned message channel tied to the expected frame and session. Verify message source and origin when applicable, validate payloads, bind capabilities to that instance and revoke them on navigation or disposal. Serve only approved immutable assets with restrictive network and navigation policies. Keep authentication secrets in the host/server boundary. Never offer a raw SQL or general fetch bridge.

The framework-independent SDK exposes readiness, schema and option discovery, authorized queries and lookups, effective capabilities, draft editing, validation, action requests, port events, refresh and disposal. Every operation uses the minimum of user permissions, declared plugin needs and configured instance scope. No official-only API.

**Localization context.** The host supplies `WidgetContext.i18n` at initialization and sends a new snapshot when preferences change. The application widget passes it to field renderers and editors through `FieldContext.i18n`. Resolve messages and cache formatters locally inside the iframe. Refresh visible DOM, Canvas and accessible text without a per-cell message, a reload or loss of drafts. The SDK exposes framework-independent translation and formatting helpers. Plugins need no private host imports.

```ts
type LocaleContext = Readonly<{
  language: string  // e.g. "en"
  locale: string    // e.g. "it-IT"
  timeZone: string  // document setting, e.g. "Europe/Rome"
}>

interface WidgetContext {
  readonly i18n: LocaleContext
  // Other SDK members omitted.
}
```

**Shared controls.** The SDK offers an optional toolbar and a typed query API to official and custom widgets. The independent `org.nubbist.filters` package publishes named values or a flat set of conditions through typed ports. Each target maps those inputs to its own permitted fields and requests its own results. Use the same field plugins for filter inputs where compatible. A single card follows the filtered selection. Forms use search for reference pickers and filters for linked data. Future card lists and charts can reuse this API.

### Public widget linking contract

Each application widget manifest declares its input and output names, friendly labels, value types and whether it accepts one or several values. Bind record ports to entity identities when configuring an instance. A field plugin remains inside its application widget. The application widget owns its external links.

| Widget | Example inputs | Example outputs |
|---|---|---|
| Table | `record` (key), `filter` (structured filter), `search` (text), `refresh` (event) | `selectedRecord` (key), `selectedRecords` (key list), `filters` (interactive conditions), `recordCount` (authorized count) |
| Tree Table | `record`, `refresh` and, in 1.0, `filter` and `search` as for Table | `selectedRecord` and `selectedRecords` with the same key types as Table |
| Card | `record` (key) | Optional permitted field values |
| Form | `record` (key), `defaults` (typed field bindings) | `savedRecord` (committed key), `saved` and `cancelled` (events) |
| Filters | Configured initial values | Named scalar values, key lists or flat sets of conditions |
| Buttons | Selection keys and typed action parameters | Approved completion events |

**SDK example.** A third-party calendar illustrates the protocol without requiring an official calendar package. It declares a date output called `selectedDate`. The designer maps it to an equality filter on `courses.starts_on`. The host converts the date into the configured filter. The calendar needs no knowledge of the receiving table.

```ts
// Calendar widget
nubbist.outputs.set("selectedDate", "2027-01-12")

// Receiving widget, in its own iframe
const unsubscribe = nubbist.inputs.onChange("filter", filter => {
  refreshRecords(filter)
})
```

**Sizing.** Keep one iframe per application widget instance. Notify it of available space through the SDK. Preserve the instance across moves and responsive changes. The host sets the frame size.

**Runtime.** Route every message through the page host and public SDK. Verify the source session, port, type and configured binding. Prefer keys or authorized opaque handles over complete records. Deliver the current input when a target becomes ready, without replaying past completion events. Ignore unchanged state, cancel superseded reads and discard late replies. Dispose of subscriptions when widgets unload.

The target requests its own authorized fields through the query service. The server independently checks source references, target scope and submitted defaults. Derive locked defaults from validated context and reject conflicting values. A link confers no permission to read or write records. The same checks apply to direct API calls, exports and custom widgets.

### Official application widget example — Tree Table

Use `org.nubbist.tree-table` to show how an independent application widget can extend Table. A designer chooses **Tree Table**, selects a table with a single parent reference back to itself and chooses the column that displays the tree. The same records can appear in a standard Table elsewhere on the page.

**Example data.** Keep this small organizational chart separate from the training register in §2. Each unit has at most one parent. A NULL parent starts a root. Several roots can coexist.

```sql
CREATE TABLE units (
  id        INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES units(id) ON DELETE RESTRICT,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL,
  staff     INTEGER NOT NULL DEFAULT 0 CHECK (staff >= 0),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX units_parent_idx ON units(parent_id);

INSERT INTO units (id, parent_id, name, type, staff) VALUES
  (1, NULL, 'National headquarters', 'National', 120),
  (2, 1, 'Liguria', 'Region', 40),
  (3, 2, 'Genova', 'Command', 65),
  (4, 3, 'Centrale', 'Station', 35),
  (5, 3, 'Bolzaneto', 'Station', 20),
  (6, 3, 'Multedo', 'Station', 18),
  (7, 2, 'Savona', 'Command', 30),
  (8, 2, 'La Spezia', 'Command', 28),
  (9, 1, 'Sardegna', 'Region', 42),
  (10, 9, 'Sassari', 'Command', 36),
  (11, 10, 'Olbia', 'Station', 22);
```

**Illustrative widget configuration**

```json
{
  "widget": "org.nubbist.tree-table",
  "entity": "units",
  "options": {
    "columns": ["name", "type", "staff"],
    "hierarchy": {
      "parentField": "parent_id",
      "treeColumn": "name",
      "initialDepth": 2,
      "indent": 16,
      "showIcons": true,
      "showLines": true
    }
  }
}
```

Open the first two levels of branches so that commands are visible. Expand *Genova* to show its stations. Selecting *Centrale* updates a linked Unit card or edit form. An Employees table can use the same selection to filter its own `unit_id` if that relationship exists. Switch to *Flat* to compare staff across units. Keep the selection by stable key whenever it remains visible.

#### Reusing Table through the public SDK

Share the grid through the optional public library `@nubbist/table`. Build the standard Table and Tree Table independently. Derive a small experimental row model from the two implementations and stabilize only the operations they both need. Table provides flat rows. Tree Table adds depth and expansion state alongside each stable key and places a disclosure control beside the existing renderer. Reuse keyboard navigation, selection, editing, copy/paste, styles, localization and field plugins.

**Illustrative MVP adapter.** Use one bounded query for the small example. The SDK supplies the configured entity and reports whether the result is complete. These names illustrate the proposed interface. The example package implements `createTreeRows` locally.

```ts
import type { WidgetContext } from "@nubbist/sdk"
import { mountTable } from "@nubbist/table"
import { createTreeRows, type TreeOptions } from "./tree-rows"

export async function mount(ctx: WidgetContext, options: TreeOptions) {
  const { columns, hierarchy } = options
  const result = await ctx.query({
    fields: [...new Set(["id", hierarchy.parentField, ...columns])],
    limit: 100
  })
  if (!result.complete) throw new Error("TREE_EXAMPLE_LIMIT")
  const rows = createTreeRows(result.rows, hierarchy)
  return mountTable(ctx, { columns, rows })
}
```

**MVP scope.** Demonstrate the widget only with the fully visible units fixture. The example limit of 100 rows is independent of ordinary Table paging. If the authorized result is incomplete, show a localized limit message and offer standard Table. Never display a partial tree as complete. Build a parent-to-children index in memory. Treat NULL as a root, handle multiple roots and reject missing parents or cycles with a generic error. Make no additional requests when expanding or collapsing.

Keep expansion state local. Support keyboard navigation and announce depth and expansion state. Edit ordinary fields through the shared commands. Keep the parent field read-only. Rebuild the index on refresh and discard stale data on revocation. Tree depth does not change the one-child-level draft limit.

Build and approve the example separately under the same manifest, package digest and sandbox rules as any other application widget. It uses one iframe, imports no private modules and needs no running Table instance. Keep the standard Table as the generator default. Version 1.0 adds the authorized hierarchy queries in §10 before offering Tree Table for general use.

### Field widgets

Every bound data field in every compliant application widget can select a compatible field plugin. This includes child rows and later widgets. Pure navigation or static instructions have no data editor. Require SDK conformance for third-party widgets claiming field support.

**Shared labels and help.** The host renders page and widget headings. The public SDK supplies resolved field appearance and reusable label, help and column-header controls to all application widgets, including third-party packages. In a Canvas grid, expose a keyboard-accessible header control in the DOM. Keep field plugins responsible for rendering and editing values. This uses the existing plugin contracts.

Use ordinary approved ES modules loaded once per package version per application iframe. Share the field loader through the SDK. No process, iframe or message round trip per cell. Keep DOM and Canvas support optional through the following proposed contract.

```ts
type ResolvedStyle = Readonly<{
  backgroundColor?: string
  textColor?: string
  bold?: boolean
}>

type CellState<T> =
  | { state: "valid", value: T }
  | { state: "null" }
  | { state: "invalid", reason: string, preview?: string }
  | { state: "error", message: string }

interface FieldContext<T> {
  readonly i18n: LocaleContext
  readonly value: T | null
  readonly style: ResolvedStyle
  readonly nullDisplay: string
  readonly canSetNull: boolean
  readonly emptyTextBehavior?: "null" | "emptyString"
}

interface EditorContext<T> extends FieldContext<T> {
  change(value: T | null): void
  commit(value: T | null): void
  cancel(): void
}

interface FieldPlugin<T> {
  format(value: T | null, options: Options, i18n: LocaleContext): string
  parse?(text: string, context: FieldContext<T>): Promise<T | null>
  render?(element: HTMLElement, context: FieldContext<T>): Dispose
  draw?(canvas: CanvasRenderingContext2D, box: Bounds, context: FieldContext<T>): void
  edit?(element: HTMLElement, context: EditorContext<T>): Dispose
}
```

**Shared NULL handling.** The SDK resolves the placeholder and clear permissions for every field plugin. It keeps draft presence separately from `CellState`. A pending default has no resolved value yet. Render the placeholder only for a genuine NULL. Keep it out of edit buffers, clipboard values and exports.

- Offer *Set NULL* for an editable scalar that permits NULL. Offer *Set empty string* separately for text where valid. Delete on a selected scalar uses the same clearing behavior as erasing its editor. For non-text fields this proposes NULL. Show a validation message for a prohibited clear and preserve the original on failure. Escape cancels the edit.
- Give nullable Booleans three choices, Yes, No and Unset. Clearing a Reference removes its key. Clear all parts of a composite reference together only when allowed. A Reference List with no relationships is `[]`. A partial selection cannot establish that the full list is empty. Follow §9 for safe removals.
- Preserve typed NULL and empty text in an internal range copy. For plain text, copy NULL as an empty cell. On plain-text paste use the destination’s clearing rule for empty cells, preview clears and allow skipping empty cells. Preserve a literal `NULL` or dash as text in text fields. Apply the same rules inside an open editor and on a selected range.

**Shared invalid-value handling.** The SDK handles `CellState<T>` before dispatch to a field plugin. Pass only valid values or genuine NULLs to the ordinary display contract. For invalid values and errors, render a consistent warning with accessible text in grids, cards and forms. A user with diagnostic permission can inspect the original value, actual storage class and reason. Show a bounded description for binary data. Keep raw values server-side unless separately authorized for inspection.

Offer *Keep original* or an explicit replacement through the normal editor. Start the replacement as a separate draft and enable Clear only if NULL is allowed. Cancel leaves the original intact. Never submit the warning text as a replacement. A formula error has no writable replacement of its own. Correct its source or definition instead.

**Shared style resolver.** The SDK supplies application widgets with the record style and supplies field renderers and editors with the resolved field style through `FieldContext.style`. The editor context extends the field context. Apply the same result to Canvas drawing, DOM rendering and the formatted-text fallback. Draw the §6 system indicators above user formatting. Supply the same resolved colors and status information to sandboxed widgets through the SDK. Keep feedback separate from the designer’s style properties. Custom packages consume the resolved properties without implementing formula evaluation, fetching extra data or creating additional iframes.

Use built-in conversions for export. Keep the field plugin’s display and editing code in its application widget. Export the authorized semantic value when no built-in display format applies. Never run browser plugin code on the server.

The grid uses synchronous draw or formatted text. A card uses DOM rendering or formatted text. Forms and the active grid editor use HTML controls. Load once and clean up listeners on unmount. An editor proposes values through change, commit and cancel callbacks. Committing in a form updates only the draft. If a custom editor is unavailable, show an explicit error and keep the field read-only unless an approved compatible fallback was configured.

Ship text, textarea, number, checkbox, date, datetime, duration, select, reference, references and link as independent field plugins. Use the duration package for the training register (§2). Support localized display with canonical values, nulls and clipboard conversion. Grid paste and editor paste must use the same conversion. Resolve reference labels through authorized, batched lookups. Report ambiguity or missing matches without silently dropping entries.

**Trust decision.** A field module can see the data and invoke the capabilities of its containing application widget. It has no separate security boundary. Require administrator approval for the exact executable package digest, including imported packages and upgrades. Bundle assets locally and reject document-supplied arbitrary URLs. A disabled or failed plugin must not erase stored data. Test module loading under the actual production iframe and content security settings before committing to this approach.

#### Custom field example — Training duration

Keep `org.nubbist.field.duration` as the default in §5. A plugin author can add **Training duration** as a second editor for the same field. Use it as the independent field plugin in the MVP SDK example.

**Install and select.** Bundle the compiled ES module as `index.js` alongside `manifest.json`. The administrator approves the exact package digest. In the designer, select *Enrolments → Duration → Field widget → Training duration*. Keep the `durationSeconds` binding and the `durationMinutes` codec. Switching back changes only the presentation. The package needs no new database column, server code or additional capabilities. It still shares its containing widget’s privileges.

**Illustrative manifest for SDK v1**

```json
{
  "id": "org.example.training-duration",
  "name": "Training duration",
  "version": "1.0.0",
  "kind": "field",
  "sdkVersion": "1",
  "entry": "index.js",
  "types": ["duration"],
  "contexts": ["table", "card", "form"],
  "capabilities": []
}
```

**Example interaction.** A stored value of 510 minutes reaches the plugin as 30,600 seconds. The grid and card display `08:30`. In an editable grid cell or form, offer direct `HH:MM` entry, −15 and +15 minute buttons, and 4, 6, 8 and 10 hour presets. The buttons provide shortcuts. Accept any whole minute, including elapsed times above 24 hours. Use the shared §5 styles above eight hours and show the excess as text in the editor. At `08:30` the excess is `00:30`. Exactly `08:00` clears the emphasis. The threshold never prevents saving.

**TypeScript excerpt.** These helpers illustrate the conversion and adjustment logic for a nonnegative, whole-minute field. Use the same parser for typing and paste. The editor keeps incomplete text locally and translates error codes through the widget’s English and Italian catalogs.

```ts
function formatDuration(seconds: number): string {
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds % 60 !== 0)
    throw new RangeError("duration.precision")
  const minutes = seconds / 60
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0")
  const mm = String(minutes % 60).padStart(2, "0")
  return hh + ":" + mm
}

function parseDuration(text: string): number {
  const match = /^(\d+):([0-5]\d)$/.exec(text.trim())
  if (!match) throw new Error("duration.format")
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60
  if (!Number.isSafeInteger(seconds)) throw new RangeError("duration.range")
  return seconds
}

function adjustDuration(text: string, step: -1 | 1, ctx: EditorContext<number>) {
  const next = Math.max(0, parseDuration(text) + step * 900)
  const display = formatDuration(next)
  ctx.change(next)
  return display
}
```

**Editor behavior.** Connect the helpers to `FieldPlugin<number>` through `format`, `parse` and `edit`. Use the SDK’s NULL and invalid-value handling before conversion. Keep empty input distinct from zero. On invalid input, preserve the text and show a localized correction. Use keyboard-accessible controls, send valid edits through `change`, call `commit` on acceptance and `cancel` on Escape, and dispose of event listeners on unmount. In a form, acceptance updates only the draft. The server checks permissions and the positive-duration rule, then encodes seconds as SQLite minutes on Save. An entry of `00:00` fails validation without changing the stored value.

### Reference and Reference List field widgets in the MVP

Both are independently packaged field plugins. Tables, cards, forms, filters and custom widgets use the same SDK for display, search, paste and key resolution. The choice of renderer never changes the underlying SQLite relationship.

| Field plugin | Value and storage | Editor |
|---|---|---|
| `org.nubbist.field.reference` | One typed key mapped to the source foreign key. Allow NULL only when permitted. | Searchable single selection with keyboard navigation and a clear control where allowed |
| `org.nubbist.field.references` | A virtual field representing a set of related keys through an ordinary SQLite junction table | Searchable multiple selection with checkboxes and removable labels. Removing a label removes only the relationship. |

**Example.** In §2, an employee’s department is a single reference. A course’s enrolments need the child editor because the operator records minutes for each participant. To test a simple list separately, use this optional, externally authored table for course instructors in a copy of the training database. The application generator leaves the business schema unchanged.

```sql
CREATE TABLE course_instructors (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  PRIMARY KEY (course_id, employee_id)
);
```

Store the virtual field on the Courses entity in `_nubbist_entities`. The following example restricts eligible instructors to employees of the selected department. This is a configurable rule for the example.

```json
{
  "name": "instructors",
  "type": "references",
  "target": "employees",
  "through": {
    "entity": "course_instructors",
    "source": "course_id",
    "target": "employee_id"
  },
  "display": {
    "primary": "full_name",
    "secondary": "department.name"
  },
  "searchFields": ["full_name"],
  "filter": "candidate.department_id === draft.department_id"
}
```

**Labels and search.** Inherit the referenced entity’s primary label and allow field overrides. Offer a secondary description, an identifying code, formula-based labels, searchable fields and a default sort. Use the existing restricted evaluator with the authorized referenced row as `record` for label formulas. Bind `department` to `employees.department_id` for the secondary label above. Use paginated autocomplete and batch label resolution for visible cells. Preserve integer, text and composite keys even when labels change.

**Candidate filters.** In picker conditions, `candidate` denotes a possible target, `draft` the proposed source row and `user` the authenticated user. Limit predicates to authorized fields and supported server-side operations. Apply access rules first. When a required dependency is missing, offer no candidates. Recheck selections after a dependency changes, flag incompatible entries and let the operator correct them. Avoid silently removing selections. Recheck eligibility on the server for every write path, including paste and import.

**Navigation.** Separate opening a reference from editing it. Use the host’s configured links and named actions to select a linked row, display a card or open an authorized detail page or edit form. Hide unavailable actions and enforce permissions again on the server. An inaccessible target must not expose its label, identifier or private fields.

### Consistent reference paste

Use one public SDK conversion and resolution path for a selected cell, its open editor, form fields and custom widgets. Reuse the same conversion rules and server resolver for CSV and TSV in 1.0 and XLSX in 1.1. Parse the outer file or clipboard grid before interpreting a list inside one cell.

1. Accept a single label or configured code for Reference. For Reference List, accept comma or semicolon separators and respect quoted labels, including embedded separators and escaped quotes. Normalize surrounding whitespace. In the list editor, accept pasted lines as separate entries. Keep ordinary rectangular spreadsheet paste intact and offer an explicit *Paste as one list* command for a column of values.
2. Resolve exact labels and codes in one authorized batch using the same candidate restrictions as the picker. Autocomplete can suggest partial matches. Never silently choose the first partial or ambiguous match.
3. Detect duplicates by resolved key, even when a label and a code identify the same record. Offer disambiguation among permitted matches. Use the same unavailable result for unknown and unauthorized values. Show unresolved tokens and preserve the original selection until the operator resolves or removes them.
4. Apply the accepted changes in one edit. Treat empty input as an explicit clear only where permitted. Copy labels with sufficient quoting for a paste back into a list. No trigger formula is required.

**Acceptance example.** Paste `"Rossi, Mario", Anna Bianchi` first into a selected list cell and then into its open editor. Both paths must resolve the same two keys. Add an unknown name and verify that neither path changes the selection until the issue is resolved.

## 8. Identity and authorization

### Three responsibilities

One organization runs one instance. Use the existing users, groups and grants to assign responsibilities. A person can hold more than one.

| Responsibility | Scope |
|---|---|
| Administrator | Manage the installation, users, groups, permissions, document admission, schema approval and executable packages. The protected `owner` group administers the instance. |
| Designer | Build pages, forms, formulas, assignments, validation rules and actions in assigned documents. Design access alone grants no runtime data access, permission management, package approval or full document export. |
| User | Read and change only the data and run only the actions permitted by current grants. |

Trust administrators and the host operator. Trust designers to define application behavior within their assigned documents, including how assignments move values between fields. Reserve permission rules and their membership data, such as `department_managers`, for administrators. Trust approved schemas and exact plugin versions within their reviewed scope. Validate every browser request and treat imported documents as untrusted until approved (§4).

### Five rules for the MVP

1. **Deny by default.** Each required permission needs an applicable grant.
2. **Denial wins.** Any matching denial overrides all ordinary grants, regardless of group or rule order.
3. **The server decides.** Every read and write goes through the same authorization service, including previews, formulas, exports and plugin requests.
4. **New fields are private.** Adding a column cannot expand an existing grant.
5. **Revocation is immediate.** Once the server acknowledges a revocation, it cannot release more data or commit changes under the revoked permission.

### Authentication and access checks

**The MVP uses local usernames and passwords.** Bootstrap the first owner through a one-time local setup. Support password change, administrator reset, activation, deactivation, logout and session revocation. Use asynchronous salted scrypt with versioned parameters, rate limits and generic login failures. Use random opaque session tokens, store their digests in home and protect cookies with Secure, HttpOnly and SameSite settings. Require HTTPS in deployment and CSRF protection for writes. Invalidate sessions after resets or deactivation. Keep identity resolution independent of permissions so a future OIDC login can resolve the same user.

The authorization service makes two successive checks.

1. **Admission.** Verify active account, current membership and document access in home. Separate opening, inspecting schema, designing UI, managing rules and downloading the full file. An instance owner can invoke a separate, explicit and audited administrative override. Ordinary requests follow the same rules for everyone.
2. **Resource decision.** Match document rules on subject (user, arbitrary group or authenticated users), operation and resource. Targets include pages, widget instances, actions, entities and fields. Apply conditions and approved relationship checks to each row, including field-level decisions within that row.

Record the approved field IDs with each entity grant. An administrator can select all current fields at once. Extending an existing grant to a new or remapped field requires explicit approval for that grant and operation. Until then, exclude the field from runtime metadata, queries, formulas, writes and filtered exports. A conditional grant applies only to matching rows within an admitted document. A field-only grant exposes only that field through an authorized record projection. An opaque handle can identify the row without disclosing a hidden key. Resource visibility cannot confer data privileges.

| Example | Expected behavior |
|---|---|
| A manager is linked to departments 2 and 5 | A configured membership test on department_managers limits visible courses accordingly. |
| A manager loses the assignment to department 5 | Courses in department 5 disappear unless another applicable rule grants access. |
| A second group denies editing courses in department 2 | The manager can still read those courses but cannot edit them. |
| A user can edit a course but cannot manage rules | The rule editor is hidden and the server rejects policy changes. |
| A user sees a course but cannot read employee notes | No notes in linked widgets, formulas, suggestions, copied values, exports, audit history or error details. |

Give administrators a visual rule editor with user/group pickers, operation toggles, conditions, relationship selection and an effective-access preview that uses the server evaluator. Protect policy inputs, such as manager assignments, against self-promotion.

### Page authorization

Add a **Pages** category to the existing access editor. Select a page and assign `view` to users, groups or authenticated users. Store the page ID and operation in `_nubbist_rules`. The sidebar flag stays in `_nubbist_pages`. Use the same rule evaluator for navigation, runtime metadata, direct routes and page-bound API calls.

- **Multiple groups.** An unspecified permission contributes no rule. A member of Employees and Managers can open a page granted to Managers when Employees has no rule. An explicit denial for Employees blocks the grant. Without a grant, deny access. The existing audited owner override still applies.
- **Condition scope.** Allow server-verified identity, group membership and approved membership predicates, such as managing at least one department. Reject references to a selected record, draft, widget state or browser input. Page access must be decidable before any widget loads.
- **Independent checks.** Require document admission and page access before serving the page. A page grant conveys no widget, action, entity, field or record privileges. Two managers can open the same Courses page and see different departments. Designing a page or changing its sidebar flag grants no runtime access.

For example, this document rule lets members of the referenced group open the Courses page. Both IDs are illustrative stable identifiers.

```json
{
  "subject": { "type": "group", "id": "training-managers" },
  "resource": { "type": "page", "id": "courses-page" },
  "operation": "view",
  "effect": "allow"
}
```

### Revocation

Coordinate changes to accounts, memberships, admission and document rules with affected requests in the single server. Order each revocation against the final permission check and commit (§9), including work already running in a database worker. Either the authorized write commits before revocation takes effect or the server rechecks current access and rolls back if permission is lost. Acknowledge the revocation only after this ordering is guaranteed. Recheck pending replies and ongoing exports before sending more data. Revocation cannot recall copies already delivered.

Invalidate affected widget capabilities, subscriptions and cached results. Notify active sessions to refresh authorization without sending protected content. If only a field or row is revoked, remove the affected data and refresh the remaining authorized view. On loss of page access, close the page, dispose of its widgets, cancel pending reads, ignore stale replies and clear its cached data and definitions. Block submission of affected drafts and remove them from the client without saving. Tell the user that access changed and unsaved changes could not be kept. This takes precedence over normal draft preservation. Rebuild navigation using §6 and recheck access on reconnect and history navigation.

### Data authorization

Enforce row predicates before search, sorting, limits, counts, lookup, aggregation or table export. Check field permissions for matches, sorting, filter choices and reference labels as well as output. Never infer a hidden value through Find, distinct values, counts or ordering. Reject unsupported requests and invalidate results after access changes. Use parameterized predicates and allowlisted identifiers. For create, check proposed values. For updates, check original and resulting scope and every changed field. For delete, check the existing row. Authorize child and junction rows independently. Recheck access after membership or policy changes and clear cached projections.

**Mixed values in access rules.** Check actual storage class and codec validity before applying a typed predicate. SQLite can evaluate `minutes > 480` as true for TEXT “N/A”. For a whole-minute duration, require `typeof(minutes) = 'integer'` and the supported numeric range before the threshold test. A cast alone is insufficient. Apply equivalent checks to every supported mapping.

If a relevant policy depends on an invalid value or an evaluation error, fail the affected authorization decision closed. An invalid input cannot establish a grant or turn a denial into a non-match. Preserve this guard through negation and compound expressions. Keep fallback functions out of policy predicates. Independently authorized records and operations remain available. Verify parity between SQLite and the server evaluator on mixed fixtures.

**NULL in access rules.** Only a true predicate can grant access. An unknown grant gives no permission. A relevant denial that evaluates to unknown blocks the operation. Support explicit `ISNULL(field)` and `field === null` tests. Require non-NULL guards for nullable identity or relationship comparisons. For example, use `record.assignee_id !== null && record.assignee_id === user.id`. Reject unguarded comparisons that could grant access because two keys are absent. A missing membership key never establishes membership. An administrator can grant access to unassigned rows explicitly. Test the same cases in the rule preview, server evaluator and SQL.

**Prevent disclosure through styles.** Check all dependencies against current row, field, relationship and widget permissions before evaluating a rule. Skip a rule with a forbidden dependency regardless of the protected value, including in previews and exports. Never send restricted values to a client for formatting. For example, a rule based on `employees.private_notes` must produce no visible distinction for a manager denied that field. Invalidate cached styles on permission changes. Styling cannot grant access, hide a required error, alter stored data or substitute for validation.

SQLite views can reveal data from other tables. Approve each exposed view with its own policy. Treat triggers and cascades as reviewed schema behavior. Do not promise per-row application checks for unseen side effects. Keep affected operations disabled when that behavior conflicts with required policy. File access bypasses application rules.

## 9. Expressions, actions and data integrity

### Application behavior and trust boundaries

| Author | Mechanism | Execution and trust |
|---|---|---|
| Application designer | Restricted TypeScript-style document expressions | Validated and interpreted in a bounded evaluator. The server repeats authoritative checks. |
| Widget developer | Full TypeScript compiled into approved browser packages | Application iframe and field modules under the widget SDK rules in §7 |
| Server administrator, after 1.0 | Installed TypeScript extensions exposing registered functions | Explicitly trusted server code under deployment control. See §14. |

Only the first two mechanisms are in the MVP. A document expression uses familiar JavaScript syntax with type checking based on Nubbist fields. It is not a TypeScript program. Never pass document text to a JavaScript engine, TypeScript compiler or SQL engine for execution. SQLite enforces database-wide integrity. The command service evaluates entity rules for Nubbist writes. An external SQL edit bypasses those rules. Keep universal invariants in SQLite.

| Purpose | Example | Authority |
|---|---|---|
| Visibility | `draft.kind === "external"` | Browser presentation |
| Eligibility | `record.status === "submitted"` | Server before action |
| Default formula | `TODAY()` for a missing start date | Server on creation, preview in draft |
| Field assignment | `newRecord.title.trim()` on title entry | Server before validation |
| Field validation | `value > 0` for a duration | Server with inline feedback |
| Record validation | `newRecord.ends_on >= newRecord.starts_on` | Server, mirrored for immediate feedback |
| User scoping | `record.user_id === user.id` | Server, compiled for filtering |
| Persistent totals and invariants | SQL views, generated columns and CHECK constraints | SQLite |

Define NULL behavior, type comparison, date storage and timezone handling explicitly. Use a smaller SQL-translatable subset for policy conditions, including configured membership tests. Reject unsupported policy expressions on save and fail closed at runtime. Test SQL results against evaluator results, particularly NULL and type conversions. Never accept SQL snippets from a widget.

### Expression language and function registry in the MVP

**Formula names are language-independent.** Use the exact registry names for functions and methods in every language, including autocomplete, signatures, examples, saved expressions and API requests. For example, `TODAY()` stays `TODAY()` in Italian. Never translate names or accept localized aliases. Keep decimal points and argument separators fixed in formula source. Translate the surrounding help and diagnostic text while preserving any quoted formula tokens.

Parse one expression, validate the entire syntax tree and resolve all names before saving. Permit typed scalar literals, declared fields, arithmetic, strict comparisons, Boolean operators, short-circuit conditions, `?:`, `??` and `?.`. Optional chaining and null fallback handle genuine NULLs only. Reject implicit numeric coercion, non-finite results, division by zero and precision loss. Preserve the four field states in §5.

Reject assignment operators inside expressions, dynamic property access, prototype access, arbitrary calls, imports, classes, loops, recursion, callbacks, asynchronous code and global objects. No formula can open files, make network calls, submit SQL, write records or query another document. Bound syntax depth, string sizes, lookup cost and total evaluation work. Apply limits to intermediate results too.

**NULL in expressions.** The syntax resembles TypeScript. Nubbist defines its own typed evaluation rules. Use `null` for a missing value. Omission belongs to a write request. There is no `undefined` formula value.

| Expression | Result |
|---|---|
| `null === null`, `null !== 0` | Both true. Strict equality distinguishes NULL from every valid non-NULL value. |
| `null + 5`, `"Name " + null`, `null < 5` | NULL. Arithmetic, concatenation and ordered comparisons propagate NULL. |
| `false && null`, `true && null` | False and NULL respectively. False determines AND. |
| `!null` | NULL. For OR, true determines the result. Otherwise a NULL operand yields NULL. |
| `condition ? a : b` | Evaluate only the selected branch. A NULL condition returns NULL without evaluating either branch. |
| `value ?? fallback` | Use the fallback only for NULL. Keep zero, false and empty text. |
| `ISBLANK(value)` | True for NULL or exactly `""`. A space, zero and false are nonblank. |
| `NULLIF(value, other)` | Return NULL when the two values are strictly equal, otherwise return the first. For example, `NULLIF(draft.notes, "")` converts empty text explicitly. |

Use `IS NULL` and `IS NOT NULL` for literal NULL comparisons in SQL. For two nullable operands, implement strict equality explicitly after type checks, including the both-NULL case. Compile only operations with matching behavior. Built-in scalar calculations propagate NULL unless their registry entry specifies otherwise. Never convert an evaluated error or incompatible value to NULL implicitly. A forbidden dependency remains unavailable.

Require exactly true for a filter match, visible widget, style, enabled action or successful validation. Give a clear missing-value error when a required check returns NULL. For an optional number, `draft.hours === null || draft.hours > 0` accepts NULL while rejecting zero. An unconditional `draft.hours > 0` requires a positive value. Apply the stricter policy rules in §8.

**Approved operations.** Resolve each method by its name and receiver type. Dispatch through the registry without exposing native objects. For example, `record.full_name.trim().toUpperCase()` normalizes a label, and `draft.department?.name ?? "Unassigned"` supplies a fallback for an absent department.

| Receiver | Supported members |
|---|---|
| Text | `length`, `trim`, `toUpperCase`, `toLowerCase`, `includes` |
| Registered entity | `lookupOne`, `lookupRecords`, `exists` |

Document case conversion and length semantics. Limit SQL compilation to the predicates that the database must evaluate with equivalent results. Keep other calculations in the shared interpreter.

**Dedicated functions.** Keep one small catalogue. The registry defines the argument types, result type, contexts, NULL and error behavior, cost, documentation, examples and optional SQL compiler for each operation.

| Category | MVP functions | Semantics |
|---|---|---|
| Calendar and time | `TODAY`, `NOW`, `DAYS`, `DATEADD` | Use the document time zone. Limit date arithmetic to whole calendar days. |
| Duration | `DURATION`, `TOTALHOURS`, `TOTALMINUTES` | Construct elapsed time from hours, minutes and seconds. Use whole seconds as in §5. Allow hours beyond 24. |
| Aggregates | `SUM`, `MIN`, `MAX`, `COUNT` | Evaluate over authorized rows or complete draft collections. |
| State and fallback | `ISNULL`, `ISBLANK`, `NULLIF`, `ISVALID`, `ISINVALID`, `ISERROR` | Distinguish missing, empty, incompatible and failed values. |
| Precision | `ROUND` | Round to a specified decimal scale with ties away from zero. Keep exact decimal amounts out of binary floating-point operations. |
| Change tracking | `CHANGED`, `PROVIDED` | Accept a literal field name in the current write context. See Entity rules below. |
| Identity and capabilities | `INGROUP`, `HASPERMISSION` | Use server-verified membership and effective capabilities. A UI hint never authorizes an operation. |

For the training register, `record.durationSeconds > DURATION(8, 0, 0)` gives the same threshold as §5. `TOTALHOURS(30600)` yields 8.5. Use the aggregates below for saved and draft totals.

**Context and execution.** Offer only the variables and functions valid at the current location. Access rules use the smaller SQL-translatable subset, including approved `INGROUP` checks. Exclude `HASPERMISSION` from policy definitions to prevent recursive decisions. Exclude time-dependent functions, draft state, change-tracking helpers, arbitrary lookups, aggregates, fallback handlers and extension functions from policies. Reject unsupported policy expressions on save. Preview and validation never bypass the server’s authoritative permission checks.

**Shared implementation.** Use one registry for the browser and server interpreter, editor and supported SQL predicates. Resolve fields and check types and allowed operations at design save. Reject stale bindings. Offer basic autocomplete for available fields and invariant function names, a clear validation message and an authorized preview. Keep server implementation code private.

### Formula data access in the MVP

Use the same expression language for calculated display fields, visibility, conditional styles, action eligibility, defaults, assignments and validation. The editor offers the inputs available in each context. `record` represents the saved row, `draft` the proposed form contents and `newRecord` the proposed row at the current stage. In the training register, bind `department` to the foreign key `courses.department_id` and `enrolments` to the child collection. The entity names below refer to registered sources in the current document.

| Designer goal | Formula | Result |
|---|---|---|
| Show the selected department in a course form | `draft.department.name` | Follows the current selection, including an unsaved change |
| Read one saved employee from an enrolment | `employees.lookupOne({id: record.employee_id}).full_name` | Returns the authorized display name |
| Find courses in the same department | `courses.lookupRecords({department_id: record.department_id})` | A filtered set of saved courses, including the current course if visible |
| Check for enrolments | `enrolments.exists({course_id: record.id})` | True when at least one authorized row matches. No rows need to be returned. |
| Count saved participants | `COUNT(enrolments.lookupRecords({course_id: record.id}))` | Counts all matching readable rows across pages |
| Show saved participant minutes | `SUM(enrolments.lookupRecords({course_id: record.id}), "durationSeconds") / 60` | Totals readable minutes for this course |
| Preview participant minutes before Save | `SUM(draft.enrolments, "durationSeconds") / 60` | Updates as the operator adds, edits or removes lines |
| Require a participant on submission | `COUNT(draft.enrolments) > 0` | Checked again on the server when configured as a submission requirement |

**Keep the grammar small.** Allow one step along a declared to-one relationship, or a named lookup with one or more equality filters combined with AND. Accept object literals only as lookup filters with fixed field names. Filter values may use literals and typed fields from the current context. Support all parts of a composite key. Resolve names statically. Reject dynamic names, unregistered methods, nested lookups and dependencies on other calculated fields in the MVP. Policy expressions retain the narrower subset above and cannot call these lookups or aggregates.

**Value-state functions.** Support `ISNULL(value)`, `ISVALID(value)`, `ISINVALID(value)` and `ISERROR(value)` for the four states in §5. Ordinary arithmetic or comparison using an incompatible value produces an evaluation error. Evaluate only the chosen conditional branch. For example, `ISVALID(record.durationSeconds) ? record.durationSeconds / 3600 : null` explicitly requests a fallback. These helpers cannot recover inaccessible data or override authorization.

**Define predictable results.** A NULL component of a relationship key yields no related rows. An explicit lookup filter such as `{assignee_id: null}` searches for NULL. `lookupOne` returns NULL for no visible match, including a missing reference. Reading a field on that NULL yields NULL. Multiple visible matches produce an ambiguity error. `lookupRecords` describes a set for aggregation without downloading its rows. `COUNT` counts all matching rows, including rows with NULL fields, and returns zero for an empty set. `SUM`, `MIN` and `MAX` take a literal numeric field name and skip NULL values. Any invalid or error input to a numeric aggregate makes that result an error. Check for these states over the entire authorized match set before relying on SQLite aggregates. All three numeric aggregates return NULL for empty or all-NULL inputs. A real sum of zero remains zero. Write `SUM(draft.lines, "amount") ?? 0` when an empty total should display zero. Reject overflow. For example, five authorized rows with 60, 120, “N/A”, 180 and NULL in a numeric field give COUNT 5 and an error for each numeric aggregate. Show unavailable results distinctly from zero and block submission if a required check cannot be evaluated.

**Reuse the authorized query service.** The server resolves saved references, filters and aggregates under the caller’s effective permissions, including widget scope when applicable. Check access to source keys, filter fields, selected fields and aggregate inputs. Apply row rules before matching or counting. Exclude unreadable field values from computation without revealing them through errors. Reject forbidden operations. Batch lookups for the visible grid window and compute totals over the full authorized match set in SQLite. Enforce work limits and report failure instead of returning partial totals. The host can reuse current authorized results and evaluate local arithmetic. Refresh dependent results when inputs, data or permissions change. Discard stale replies.

**Keep saved and proposed data separate.** Entity lookups read stored rows. A draft collection starts with the authorized saved children, applies each edit once, includes temporary rows and excludes explicit deletions. Never add a draft total to a saved total. For a new course with lines of 510 and 15 minutes the form shows 525 before any insert. Removing the second line changes the preview to 510. Cancel leaves the database unchanged.

For an existing course, compute over the complete authorized collection even when the editor displays one page. If the browser lacks the full set, request a server preview. On Save the server reconstructs the proposal from current rows and verified changes inside the transaction, then repeats required lookups and checks. Ignore client-supplied totals. A user’s visible subtotal cannot establish a global invariant over hidden rows. Enforce such invariants in SQLite or a protected operation with complete scope and safe errors.

### Entity rules in the MVP

Give designers one **Rules** panel on the entity, with a filtered view on each field. Keep access rules in the separate authorization editor. Offer two rule types. **Assignments** calculate values. **Validations** check the result. Each assignment targets one field in the current record. Each formula returns a typed result. Only the command service applies the declared changes. Use existing metadata, the expression registry and the public preview and save commands.

| Designer choice | When it runs | Example |
|---|---|---|
| Default formula | Create, only for an omitted field | Suggest `TODAY()` for `starts_on` |
| Assignment | Create or change of the title | Set `title` to `newRecord.title.trim()` |
| Related assignments | Status changes to approved | Set `approved_at` and `approved_by` from the same clock and user snapshot |
| Field validation | Check a proposed field | `value > 0` with “Enter a duration greater than zero.” |
| Record validation | Check the complete proposed row | `newRecord.ends_on >= newRecord.starts_on` with “Choose an end date on or after the start date.” |
| Parent-child validation | Check the proposed aggregate | `COUNT(draft.enrolments) > 0` with “Add at least one participant.” |

**Context.** `operation` is `"create"`, `"update"` or `"delete"`. `record` is the stored row, `newRecord` the proposed row at the current step, `draft` the assembled proposal including children, and `user` the verified actor. A field rule also receives `value` when resolved and, on update, `oldValue`. Expose only available bindings. Creation has no previous record. Deletion uses existing-row permissions and action preconditions. Revalidate the surviving parent after a child deletion.

- `PROVIDED("title")` checks the authorized input before automatic values are added. Explicit NULL, zero, false and a resubmitted unchanged value count. An omitted field, a preview result or a generated default does not count.
- `CHANGED("title")` compares the typed proposal before assignments to the stored value on update. Clearing a non-NULL field counts. Resubmitting the same value does not. Use `CHANGED` only for updates and the create event for new rows. Do not equate inaccessible, invalid or pending values with NULL.
- Server time and identity are captured once per submission, including every row in a batch. Previews are provisional. Keep the original user edits separate from derived values. Rebuild each preview from the original edits so repeated previews never compound a calculation. Recompute on the server and ignore client claims about rule outputs, prior values or changes. When an unchanged update would only refresh a timestamp, skip the write.

**One assignment pass.** Use the same sequence for preview and Save. The server repeats it from authorized input inside the write transaction.

1. Assemble explicit input and verified initial bindings. Apply application defaults to omitted insert fields only. Evaluate defaults against the same initial input. Respect *Use database default* and explicit NULL. Leave remaining omissions to SQLite.
2. Freeze the resulting proposed row as `newRecord`. On create or update, evaluate every applicable assignment against that snapshot. Allow an optional Boolean condition, including `CHANGED` on update. False skips the assignment. An unresolved condition or calculation error blocks submission with a safe message.
3. Check every generated change and apply all results together. Validate the final row and the complete parent-child proposal. Check authorization again before commit.

Allow only one assignment per target field per operation. Reject duplicate targets at design save. An assignment can normalize its own input. Use `!PROVIDED("title")` when explicit input should win. Assignment results cannot activate other rules in the same pass. Changing the order of assignments has no effect.

For example, given the title `"  Safety  "`, a title assignment using `newRecord.title.trim()` stores `"Safety"`. A second assignment copying `newRecord.title` to another field receives the original input with spaces. A validator sees both final values.

Limit targets to writable fields on the current row. No SQL, arbitrary code, other-row writes, automatic action calls, messages or network activity. Check user edits and generated changes independently against field and row permissions. Reject client overrides of protected audit fields. For those fields allow only administrator-approved server bindings to verified identity or time. A formula cannot grant itself access. Keep database-generated columns and identities under SQLite control. Review native triggers and avoid assigning the same field in both layers.

**Validation editor.** Offer required, nonblank, minimum and maximum values, text length, allowed choices, date bounds and valid references as built-in checks. Support multiple named Boolean rules with a custom plain-text message and optional affected fields. Use authorized lookups and aggregates from the existing query service. Validate the final typed values after assignment. Check parent-child rules over the full proposed collection, including unsaved edits and explicit removals. Check duplicate participants by comparing the proposed enrolment keys. Retain the composite key in §2 for concurrent writes.

Only true passes a mandatory check. False displays the configured correction. NULL requests missing information. A failed calculation or unavailable dependency blocks the save and returns a safe explanation. For an optional number, `value === null || value > 0` explicitly accepts NULL. Preserve the legacy-value handling below. Show feedback while editing and on leaving a field. Show a linked summary on submission and keep the draft editable. Use the same error format for validation and database failures (§10).

**Metadata example.** The following example uses an approvals entity where approval occurs on update and the administrator has authorized the audit bindings. The formula strings are parsed through the restricted registry. Bind field names to stable IDs on design save.

```json
{
  "name": "approvals",
  "assignments": [
    {
      "field": "approved_at",
      "operations": ["update"],
      "condition": "CHANGED(\"status\") && newRecord.status === \"approved\"",
      "formula": "NOW()"
    },
    {
      "field": "approved_by",
      "operations": ["update"],
      "condition": "CHANGED(\"status\") && newRecord.status === \"approved\"",
      "formula": "user.id"
    }
  ],
  "validations": [
    {
      "name": "Approval date",
      "formula": "newRecord.status !== \"approved\" || newRecord.approved_at !== null",
      "message": "The approval date is missing. Review the approval or contact the administrator.",
      "fields": ["approved_at"]
    }
  ]
}
```

### Evaluating style conditions

Check style conditions when saving the design. Permit only current-row fields, literal values and pure scalar operations. Exclude related records, lookups, aggregates, calculated fields and time-dependent functions from style conditions. Apply §8 before evaluating a rule.

For display, bind `record` to the saved row or to that row’s current draft values while editing. Each child has its own row. Reevaluate on edit, reload or permission change. Cancel restores the saved appearance. Skip a condition that is unavailable, NULL or in error. Use the first true rule per scope as described in §5. Keep the saved `record` binding unchanged for other formula contexts.

For non-style formulas, take one time snapshot per evaluation and use one verified server clock for the entire submission. Refresh time-dependent displays on ordinary refresh. Keep `TODAY()` and `NOW()` outside access policies.

### Named actions

A named action declares target, parameters, eligibility, confirmation and a bounded operation. Start with navigation, open record/form, create, update, delete, submit a related set and export authorized CSV. The buttons plugin binds several buttons to actions. Execute permission alone cannot bypass write rules. Server-side action definitions control permitted fields and inputs. The host applies the §6 confirmation rules to destructive requests from built-in controls and the public SDK. Designers cannot remove a required confirmation. The command service rechecks permissions, targets and versions at execution. Complex workflows and external calls are deferred.

### Form and grid semantics

The MVP accepts interactive edits, clipboard paste, named actions and widget SDK requests. The file readers in §14 join this same write path in their assigned releases. Transferring a complete SQLite document follows §4 separately.

- New records open a draft by default. Editing the first field creates no business row. No database lock is held during user interaction.
- Support one-to-one sections, many-to-one selectors, one-to-many child tables and many-to-many junction editors, one child level deep. Infer from foreign keys and confirm ambiguous relationships. Model junctions with payload fields as editable rows.
- Track omitted, explicitly cleared and supplied fields independently for every parent and child. Apply §5 to edits, paste, actions and imports. If a database-generated default is unknown during preview, show it as pending. Perform any dependent checks on the actual resulting row inside the transaction before commit. Fail closed if the operation cannot be authorized safely.
- A draft carries temporary parent/child IDs, edited values, explicit deletions and versions of loaded rows. Never interpret an omitted or unauthorized child as deleted. Only permit replacement of an entire collection when its complete membership and version were checked.
- The grid offers read-only, inline, form-only and mixed editing. Validate the full resulting record on inline edit. Enforce cross-row invariants on all write routes, or require the named aggregate action and disallow standalone changes. Paste previews conversion failures and submits a bounded batch atomically.
- Apply field, complete-record and parent-child checks. For example, reject duplicate participants and a course with no participants when required. Form-specific hints can vary. Required data invariants belong to the entity, protected action or SQLite.

### Editing a record with legacy exceptions

Track field presence and explicit changes. Validate new values through the configured codecs on every write route, including forms, inline edits, paste, imports, SDK calls and actions. Reject a new invalid value even when replacing an older invalid value. Permit a valid correction, an explicitly allowed NULL or an authorized deletion, subject to all applicable constraints.

For an unrelated edit, reread the current row on the server and retain unchanged exceptions as typed states. Run complete-record and parent-child checks on the proposal. An existing incompatibility alone does not block the edit. If a mandatory check depends on the invalid value and cannot be evaluated, reject the operation with a safe explanation. Include only columns changed by an authorized edit or assignment in the UPDATE. Never trust a client-supplied raw value or compatibility flag to bypass validation. Preserve SQLite constraints, check the resulting stored values for changed fields and reject unintended changes to protected legacy values before commit.

For example, editing an activity description can leave its legacy duration “N/A” untouched. A new duration of 09:15 stores INTEGER 555. Submitting another invalid duration fails and the transaction leaves the original row intact.

### Saving reference selections

Keep pending keys and explicit additions and removals in the draft. Cancel writes nothing. At Save, recheck source and target permissions, the resulting row, candidate filters and relationship versions inside the same transaction. Authorize each junction insert and delete separately. For a new parent, insert it once and bind its generated key to the proposed relationships. Roll back the entire operation on a stale relationship, failed check or constraint violation.

For edits, apply only the requested differences. Removing an instructor deletes the corresponding `course_instructors` row and preserves the employee. Preserve hidden, unloaded and untouched relationships, including during paste or clear. Require verified complete membership, authorization and an unchanged version for a full replacement. Reject unsafe replacement and offer explicit additions and removals instead.

### One save path

```text
Form / Grid / Buttons / Custom widget / Internal API
             ↓
Known operation + draft changes + expected versions
             ↓
Session, admission, request and size checks
             ↓
Begin short document write transaction
  Read current records and versions, verify relationship ownership
  Decode values, authorize submitted changes and assemble the draft
  Apply defaults, evaluate assignments once per row, verify and merge results
  Rerun authorized lookups and validate fields, records and parent-child rules
  Encode only new or changed fields and reject unrepresentable values
  Insert parent, bind generated key, apply child changes in dependency order
  Reread affected rows after database defaults and native triggers
  Rerun dependent validation on the final proposal without repeating assignments
  Recheck stored values, retained exceptions and final invariants
  Recheck current permissions and coordinate with revocations through commit (§8)
  Record audit entries and advance revision
             ↓
Commit succeeds → authorized result and refresh signal
Failure         → roll back if active, preserve draft and report safe errors (§10)
```

Include commit-time constraint errors in rollback handling. If a database trigger changed an assignment input, verify the stored result remains consistent or reject the write. Return actionable field and row errors without raw SQL or hidden values. A stale version produces a conflict, preserves the user's draft and offers reload or reconciliation. Initial versioning may use a server-issued opaque token over current stored values and relevant membership, avoiding business-table revision columns. Verify inside the write transaction. Test concurrent additions to child collections.

## 10. API, concurrency and audit

Keep the MVP HTTP API internal to the web host. The public plugin SDK is the supported extension interface. The proposed HTTP surface is deliberately small.

| Operation | Suggested route under /api |
|---|---|
| Login, logout, current identity | POST /login, POST /logout, GET /me |
| Update own interface language and regional format | PATCH /me/preferences |
| Manage accounts, groups and documents | /admin/users, /admin/groups, /admin/documents |
| Accessible documents and authorized runtime definitions | GET /documents, GET /documents/:id/runtime |
| Inspect, generate and save design | GET /documents/:id/schema, POST /documents/:id/generate, PUT /documents/:id/design |
| Access rules and permission previews | /documents/:id/rules, /documents/:id/access-preview |
| Query records, Find matches, filter choices, references or saved formula results | POST /documents/:id/query |
| Preview draft formulas, validate or execute a command | POST /documents/:id/validate, POST /documents/:id/execute |
| Change notification | GET /documents/:id/events |
| Filtered CSV and privileged document export | POST /documents/:id/csv, GET /documents/:id/export |

**MVP CSV.** Apply the grid’s authorized query, filters, linked scope and order across all matching pages. Export permitted visible fields in widget order. Use canonical scalar values, authorized reference labels and blank cells for NULL. Never substitute a hidden key for a missing label. Disclose the loss of distinction between NULL and empty text. Apply spreadsheet formula protection. The export dialog, configurable NULL token and basic presentation formatting arrive in 1.0 (§14).

**Runtime metadata.** Filter `GET /documents/:id/runtime` on the server. Exclude denied page definitions, widget configurations and links to denied destinations. Omit titles, icons and descriptions for denied pages, widgets and fields, including shared entity metadata. Remove revoked help from active popovers and cached projections. Preserve authorized unlisted pages for direct navigation. Resolve each page-bound widget or action against its registered page and check the caller’s current access. Reject attempts to bypass a denied page by changing a URL or submitting a widget ID directly.

### Friendly validation and SQLite messages in the MVP

Give people a correction they can act on. Say what happened, point to the relevant field or row when known, and explain what to do next. Use the designer’s label, plain text and the user’s units. For a confirmed success, use a short message such as “Course saved.” A person entering hours and minutes should see “Enter a duration greater than zero.” Keep the internal column name and the SQL expression out of the message.

**One server-side translator.** Route SQLite exceptions from opening, reading, writing and committing through the SQLite adapter. Use the numeric extended result code when available, its primary category otherwise, the attempted operation, reviewed schema metadata and the current command’s authorized field and draft-row bindings. Test the driver on the pinned Node.js runtime. Never rely on parsing English driver text to identify a constraint. A result code alone cannot reliably identify a field. For example, a failed enrolment insert may involve either the course or the employee. If both references are visible but the failing one is unclear, say “Check the course and participant selections, then save again.” In particular, a deferred failure at commit may have no safe row attribution.

| Internal signal | Example shown to the user when the cause is confirmed and visible |
|---|---|
| `SQLITE_CONSTRAINT_NOTNULL` | “Enter a course title.” |
| `SQLITE_CONSTRAINT_UNIQUE` | “This department name is already in use. Choose another name.” |
| `SQLITE_CONSTRAINT_PRIMARYKEY` on the enrolment pair | “This participant is already enrolled. Edit the existing enrolment or choose another participant.” |
| `SQLITE_CONSTRAINT_FOREIGNKEY` when saving a reference | “Select an available department and save again.” |
| `SQLITE_CONSTRAINT_FOREIGNKEY` when deleting a referenced item | “You can’t delete this department while courses still use it. Reassign those courses first.” |
| `SQLITE_CONSTRAINT_CHECK` | “Choose an end date on or after the start date.” |
| `SQLITE_CONSTRAINT_DATATYPE` | “Enter a whole number for the participant count.” |
| `SQLITE_CONSTRAINT_TRIGGER` | Use an approved message for a verified rule. Otherwise use the general save message below. |
| `SQLITE_BUSY` or `SQLITE_LOCKED` after a confirmed unsuccessful save | “The document is busy. Wait a moment and try saving again.” |
| `SQLITE_READONLY` | “This document is read-only. Ask the administrator to enable editing.” |
| `SQLITE_FULL` | “There isn’t enough storage to save your changes. Contact the administrator.” |
| Document open or read failure | “We couldn’t load this document. Contact the administrator and include the reference below.” |

**Safe fallback.** Let designers associate a plain-text correction with a known constraint and approved visible fields in the entity editor. Recheck mappings after schema changes. Prefer a specific, verified correction, then an applicable category message, then a general message. If the cause is uncertain or could expose hidden rows, use the same public error code and wording as for an unclassified failure. For example, “We couldn’t save your changes. Review your entries or contact the administrator with this reference.” Never reveal the existence of a private record, guess the offending field, or echo SQLite text, trigger `RAISE` payloads, SQL, file paths, stack traces or conflicting values. Keep redacted technical diagnostics in restricted server logs with an opaque support reference.

**Shared response.** Return an array of issues through the API and SDK. Each carries a stable public `code`, a safe fallback `message` and optional typed `params` approved for that code. Include a draft row ID and authorized field IDs only when reliably known. Return the transaction outcome and a retry hint separately. For built-in issues, look up the code in the local error catalog and format authorized parameters using the user’s locale. For example, `validation.minimum` with `{"minimum": 1}` can display “Enter a value of at least 1.” or “Inserisci un valore almeno pari a 1.” Fall back to the English catalog and then the server’s safe plain text. Never include a hidden value, driver text or an unapproved identifier in parameters.

Mark designer-authored corrections with `"messageSource": "document"` and show their plain text verbatim. Omit translation parameters for these messages. The following example reports a duplicate within the user’s own visible draft.

```json
{
  "outcome": "not_saved",
  "retryable": false,
  "issues": [
    {
      "code": "duplicate_participant",
      "messageSource": "document",
      "rowId": "draft-line-2",
      "fields": ["employee_id"],
      "message": "This participant appears twice. Remove one entry or choose another participant."
    }
  ]
}
```

**Recovery.** Apply the §6 error treatment and link each issue from the accessible summary to its input or grid cell. Mark the relevant grid cell, child row or import line when known. Show document-level errors above the form. Preserve authorized edits and focus the first correction. Collect independent validation issues before writing. Stop on a database failure and roll back the entire batch if still active. When rollback is confirmed and the draft was retained, say “No changes were saved. Your entries are still here.” Retry only after a known failure where retry is safe. If the save outcome is uncertain, show “We couldn’t confirm the save. Refresh and check your changes before trying again.” Keep the draft for reconciliation and never replay the write automatically. Send success events only after a confirmed commit.

### Widget query contract

Use the existing query route for rows, Find navigation and distinct filter choices. The SDK supplies widget identity and link context separately. This example finds employees whose full names contain “rossi” and whose department ID is 1 or 3.

```json
{
  "entity": "employees",
  "search": { "text": "rossi", "fields": ["full_name"] },
  "filter": {
    "and": [
      { "field": "department_id", "op": "in", "value": [1, 3] }
    ]
  },
  "sort": [
    { "field": "full_name", "direction": "asc" },
    { "field": "id", "direction": "asc" }
  ],
  "limit": 100
}
```

Resolve the registered source and fixed filters from the saved widget definition. Validate link inputs against configured bindings and current access. An absent required input cannot widen the query. Allowlist operators and fields, bind typed values and treat search text literally. Accept a flat list of conditions with bounded value lists. Limit condition count, page size and query work. Apply §6 to the full authorized set before pagination. Share this scope with matching counts, widget summaries and filtered exports. Explicit entity lookups in formulas keep their own predicates (§9).

Fetch only the requested window, matching cell locations or a page of distinct choices. Mark a row window `complete` only when it contains the entire authorized result for that query. The §7 Tree Table example requires this check before building its in-memory index. Use stable keys for paging. When a read-only source lacks a reliable key, use a bounded snapshot for consistent navigation or disable cross-page navigation with a clear explanation. Reset paging when the query changes and discard stale responses. No full-table download is needed for search.

#### Hierarchy queries in version 1.0

Extend the public query route for a configured self-reference with requests for visible roots, children of a visible key and the visible path to a match. Keep the existing authorization, paging and query limits. Fetch roots first and load children on expansion. Sort and page each sibling group separately with a stable key as the final tie-breaker. Return `hasChildren` only for children in scope. Bound traversal, detect repeated keys and stop safely on malformed data.

- **Visibility.** Apply access rules, widget scope and fixed and linked filters before building paths. A visible unit whose parent is outside that scope appears as a root. Show no hidden key, placeholder, count or gap in depth. Never rewrite the stored parent. If the relationship itself is unavailable, disable tree mode. Clear cached branches and stale selections on revocation.
- **Search.** Find matches across the full permitted scope, including collapsed branches. In tree mode include permitted ancestors for context, stopping at the first unavailable parent. Mark context rows separately and exclude them from match counts and filtered exports. In flat mode show only matches. Restore the prior expansion state when search clears.
- **Changes.** A move edits only the unit’s parent reference through the normal command service. Check write access, target eligibility and row version. The §7 schema rejects direct self-links and restricts parent deletion. For editable hierarchies, enforce acyclicity inside the transaction across the complete graph, including hidden rows, on every write path. Use a reviewed database trigger or equivalent server check for inserts and updates, including paste and import. Reject unsafe changes without disclosing hidden data. Hierarchy position grants no access.

### Formula requests and transaction handling

Request formula results by stored definition ID with typed record or draft inputs. Resolve the definition and validate its context on the server. Reuse the query and validation routes. Widgets cannot submit executable expressions or SQL.

Use typed JSON contracts. Carry SQL NULL as JSON `null`. Check property presence before reading its value. Reject `undefined` in SDK write payloads before serialization. Build INSERT and UPDATE column lists from authorized inputs and rule outputs, preserving remaining omissions. Reject prohibited explicit NULLs before SQLite can substitute a generated key or replacement default. For queries use a dedicated operator such as `{"field":"private_notes","op":"isNull"}` without a comparison value. Cap page and batch sizes. Bind values, quote checked identifiers, use deterministic ordering with a unique tie breaker and fetch only visible data windows where possible. Protect spreadsheet exports against formula injection. Every table export follows the caller's data policy. Exporting a whole document requires separate, elevated permission.

Use local storage, WAL, foreign keys verified on every connection and a bounded busy timeout. Serialize short writes per document. Keep synchronous database work off the HTTP event loop using a bounded worker pool and consistent document routing. Avoid opening a worker for every inactive document. Enforce resource and execution limits. Profile contention before introducing more connections.

After commit, send an authorized SSE invalidation with no record payload. Coalesce refreshes and refetch current authorized data on reconnect. Keep dirty drafts and indicate stale data while access remains valid. Follow §8 on revocation. If change timing itself is sensitive, use periodic refresh for restricted users.

Record actor, time, operation, target and transaction ID for direct Nubbist mutations in the same document transaction. Apply field visibility and retention limits to optional value diffs. Audit account and group administration in home. This log does not guarantee coverage of external SQL writes or every trigger side effect. It is not tamper-proof against filesystem administrators.

## 11. Deployment and governance

Publish one MVP artifact, an OCI image for rootless Podman and Docker. Keep native Node.js startup from a checkout for developers. Add the published native archive in 1.0. Publish a Containerfile, example Podman Quadlet, persistent-volume instructions, HTTPS reverse-proxy example and documented first-owner setup. Use private local storage, no default password, no mandatory external calls and no telemetry by default.

```text
/data/home.sqlite
/data/documents/<id>.sqlite
/data/packages/<digest>/      approved package cache
```

In the MVP, operators manage backups outside Nubbist. Document how to stop the service, preserve the complete data directory and configuration on independent protected storage, safeguard secrets separately and restart the service. Include this procedure before migrations. Document owner account recovery, upgrades, package revocation, schema maintenance and rollback. Built-in manual backup and restore tools arrive in version 1.0 (§14).

Maintain one open-source feature set including future SSO. Proposed licensing for review is AGPL-3.0-or-later for Core and MIT for the public protocol, SDK and official widget examples. Decide official production widget licensing before publishing. Document contribution terms, dependency licenses and a security reporting channel.

**Name and logo decision · 28 December 2026.** Keep Nubbist and the rising-bolt logo (§6). The preliminary UIBM and WIPO searches found no exact name match. The closest software-related names identified were [NUBBIUS in Spain](https://ceo.oepm.es/detalleExpediente?numExp=M2951798) and [NUBIS in Portugal](https://branddb.wipo.int/en/brand/PT502011050000483574). TMview was unavailable, so the search does not establish trademark clearance. No further trademark review is planned.

### Continuous integration and release packaging

Start continuous integration (CI) in Phase 0. Keep one set of npm scripts at the workspace root for developers and GitHub Actions. Use one pinned Node.js LTS version for the MVP, commit the lockfile and run the same checks for official widgets and Core. Use Dependabot for dependency update proposals. Nubbist installations remain independent of GitHub.

**Local checks.** From a clean checkout, install the pinned dependencies, provision the Playwright browser once browser tests are enabled, and run the pull-request checks.

```sh
npm ci
npx playwright install chromium
npm run check
```

Use Biome for formatting and linting and TypeScript for type checking. Keep `npm run check` read-only with respect to tracked sources. Make each step independently reproducible.

| Command | Purpose |
|---|---|
| `npm run format` | Apply formatting locally. CI checks formatting without rewriting files. |
| `npm run lint` and `npm run typecheck` | Check formatting, lint rules, package boundaries (§3) and types across workspaces. |
| `npm run test:unit` | Run Vitest tests for codecs, expressions, rules and translation catalogs. |
| `npm run test:integration` | Run the server against isolated temporary SQLite files built from §2. Exercise authorization, transactions and migrations. |
| `npm run build` | Produce the server, web application and independently packaged widget assets. |
| `npm run test:e2e` | Run the complete Playwright suite with independent sessions. Mark essential browser journeys for the shorter pull-request run. |
| `npm run check` | Run lint, type checks, unit and integration tests, the production build and the essential browser journeys. |

**Three shared workflows.** Keep workflow files in `.github/workflows/`. Add checks as their features become available in §12. Use synthetic data. Report a failed check with the affected package, test and local reproduction command.

| Workflow | Trigger | Required work |
|---|---|---|
| `ci.yml` | Pull requests and pushes to the main branch | Run the clean-checkout commands above. Require a passing result before merge. Aim for under five minutes and measure the actual time during the prototype. |
| `nightly.yml` | Nightly on the main branch | Run the full functional suite with concurrent edits, migration rollback, plugin compatibility, document transfer and accessibility scans. Include container startup once available. |
| `release.yml` | Authorized version tag such as `v0.9.0` | Verify tag and application version agreement. Run the full suite and the §13 sizing benchmark on the tagged revision. Build and test each release artifact on a clean installation before publishing. |

**Publication.** Build the OCI image with Podman or Docker. Test the exact image intended for distribution. Include checksums, a software bill of materials (SBOM) and release notes with upgrade instructions. Publish supporting files through GitHub Releases and the image through GitHub Container Registry. From 1.0, apply the same checks to the native archive and publish it through GitHub Releases. Grant publication credentials only to the release job. A failed check blocks publication. Deployment remains an operator decision.

### Versioning

Use semantic versions for the application. Treat `0.1.0` as the working prototype milestone after Phase 0 exit, subsequent `0.x` milestones before `0.9.0` as development builds, `0.9.0` as the feature-complete MVP and later `0.9.x` patches as stabilization. Begin public release packaging in Phase 6. Version `1.0.0` is the first stable release, followed by `1.1.0` as specified in §14.

Version the widget SDK, its protocol and the document metadata schema independently of the application. Record supported versions with each release. Test upgrades from supported earlier versions and reject unsupported documents or plugins with a useful diagnostic before making changes.

## 12. Implementation phases and exit criteria

Build in dependency order. Each phase delivers a runnable increment with tests. Phases 0–5 are development milestones. Phase 6 is the first deployable multi-user MVP. Estimate delivery dates after measuring the prototype and confirming team capacity. Protocol v1 in Phase 3 identifies the widget contract. Product version 1.0 follows the MVP (§14).

### Phase 0 — Prove the riskiest interactions

**Decision after Phase 0.9 — GO WITH CONDITIONS.** Retain the architecture and use synthetic data only. The [feasibility review](https://github.com/emanuelegissi/nubbist/blob/f511d540100b9d6bd7c7cb7e361e9d2f0dbbd9e6/docs/phase-0-review.md) covers prototype `30e9df4`. Three checks remained open at that review. The work item numbers below are independent of application versions.

**What the prototype established**

- The local service and SQLite adapter preserve signed 64-bit keys and recover from failed writes and deferred commit failures. A test-only authorizer denied one view read and one trigger update on synthetic `_nubbist_settings` with SQLite code 23. Universal enforcement remains a Phase 1 requirement.
- Sandboxed Table and Card use host-mediated SDK v0. A separately built trusted duration field accepts `08:30`, passes 30,600 seconds through the SDK and stores 510 minutes. Reopening and copying preserve the formatted value. Tree Table reuses the public grid with a bounded hierarchy.
- The Home shell and widgets exercise offline English and Italian catalogs and responsive 8+4 stacking. The shared bounded interpreter validates syntax before evaluation and has browser and server parity tests.
- The grid exposes formatted text through its accessibility layer. Card and the editor use the DOM. Missing field modules leave affected values unavailable or read-only. No second grid renderer is planned. Manual screen-reader checks remain open.

**Phase 0.10 — Three checks before Phase 1**

1. **Localized decimals.** Use a synthetic decimal field. Type and paste `1234.56` in en-US and `1234,56` in it-IT through the same parser in a selected cell and an open editor. Both must produce the same number. Table and Card must show `1,234.56` or `1.234,56` consistently. Cover zero and negatives. Reject ambiguous or invalid input without changing the saved value. Keep the parsing locale fixed during an edit and redisplay in the current locale on save. Keep staff counts integral and nonnegative. Leave the business schema unchanged.
2. **Resize across frames.** Add a keyboard-accessible host divider between the Safety Table and linked Card on the 12-column CSS grid. Start at 8+4. Finish a pointer drag over an active iframe and verify focus, selection, open draft and linked Card state survive without remounting either frame. Repeat with the keyboard and check narrow stacking and return. Defer saved placements and designer controls to Phase 4.
3. **Browser isolation.** Enable a cookie-protected endpoint only in tests. Verify a successful host request and a denied unauthenticated control. With the existing sandbox and CSP, verify the widget cannot read the synthetic session. Use server-side request counts to prove that zero direct widget requests reach the endpoint. Repeat against real sessions in Phase 1.

**Phase 0.10 exit decision — GO for Phase 1.** The [closure evidence](phase-0-review.md#phase-010-closure--29-december-2026) records the three checks, local CI results and development and compiled startup. CSS Grid suffices for the prototype. The browser test uses a synthetic credential and a test-only route. The SQLite authorizer demonstration covers one test connection. These findings grant no deployment clearance.

### Phase 1 — Establish the instance and document boundary

- **CI.** Check clean setup, sign-in, document isolation, schema inspection, metadata migrations and language fallback. Start `nightly.yml` with the full suite available so far.
- Consolidate the prototype catalogs into the shared i18n package and complete language and locale resolution, profile controls and preference persistence. Translate sign-in and administration.
- Keep demo routes separate from admitted documents. Implement home and document metadata migrations, first owner, local credentials, sessions, users, groups, document registration, snapshot import, schema inspection and admission. Keep transferred documents closed pending review.
- Establish default-deny behavior before admitting non-owner accounts. Before admitting snapshots, install the metadata policy on every relevant connection, including after reopen or recovery. Fail closed if installation fails. Reserve metadata names, validate imported schemas and packages, and detect new or remapped fields during schema comparison.
- Inspect declared types, affinity and STRICT mode. Reuse the Phase 0 locale cases for numbers and cover date-only values. Implement shared codecs, per-cell state detection, exact round-trip tests for supported values and permission-aware compatibility reports.
- Define entity, key, typed value and query contracts. Support read-only access to one authorized source.

**Exit test.** Register two documents with the same table names. A user admitted to only one cannot discover or query the other by changing the URL. Compare business schema definitions before and after registration. Verify that a signed-in host succeeds, widgets cannot read the session or directly call the authenticated API, and expired or revoked sessions fail. Test indirect and nested reads and writes to reserved metadata through business views and triggers, including after reopen and recovery. Confirm rollback leaves business data and metadata unchanged.

### Phase 2 — Build authorization and transactional data services

- **CI.** Run permission, rollback and stale-write regressions on every pull request. Compare formula results across browser, server and supported SQL. Add concurrent sessions and migration failure cases to the nightly suite.
- **Expressions and values (§§5, 9).** Build the typed registry and bounded interpreter. Test binding, context limits, short-circuiting, NULLs, precision, mixed values and aggregate errors across browser, server and supported SQL. Reject incompatible mappings.
- **Access (§8).** Implement the administrator’s policy editor, effective-access preview, membership checks, page `view`, row restrictions and field masking. Bind entity grants to approved field IDs and coordinate revocation with in-flight reads and commits. Use fixture definitions until Phase 4. Enforce access on runtime metadata and page requests. Fail closed on invalid policy inputs. Check that restricted inputs cannot affect styles.
- **Queries (§§6–7, 10).** Compile search, Find, filters, ordering, distinct values, paginated candidate lists and batched reference resolution. Reuse authorized queries for formula lookups and aggregates. Keep lookup syntax out of access rules.
- **Commands (§9).** Use one transaction service for individual edits, bounded batches, junction changes and one child level. Verify links, locked defaults, keys, versions and permissions. Apply defaults and one simultaneous assignment pass per row, validate the proposal, write changed fields and audit the result. Test omitted inputs, `CHANGED` and `PROVIDED`.
- **API tests (§10).** Test anonymous requests and requests by users, designers and administrators. Exercise owner recovery separately. Check safe SQLite issue codes, localization parameters and fallbacks. Include mixed group decisions, composite keys, hidden relationships, missing parents and concurrent edits.

**Exit test.** A manager sees courses only in assigned departments. Removing a department assignment takes effect immediately. Race a save against revocation and check both possible orderings against §8. An unauthorized child or stale update invalidates an entire transaction. Denied data never reaches the client, including through search, ordering, filter choices, reference labels or formulas. Verify that hidden rows do not change visible counts or totals.

### Phase 3 — Deliver the plugin runtime and spreadsheet experience

- **CI.** Test an independently built widget and the Training duration package against the public SDK v1 contract. Exercise iframe focus, keyboard controls, reference paste and offline catalogs. Add axe-core scans to the nightly suite.
- **Runtime (§7).** Stabilize widget protocol v1, package installation, digest approval, embedded assets, registry and SDK test harness. Route typed ports, deliver initial values, discard stale replies and clean up subscriptions. Recheck access on membership changes and reconnect.
- **Packages.** Deliver table, card, Markdown, buttons, filters and the field packages, including duration and both reference editors. Support keyboard navigation, range selection, column controls, inline edits and bounded atomic paste. Verify identical reference conversion in a selected cell and its open editor.
- **Tree Table example (§7).** Build Table and Tree Table independently against SDK v1 in CI. Share the experimental row model in `@nubbist/table`. Verify bounded loading, local expansion, selection and editing with the same field packages.
- **Query and refresh.** Connect the SDK toolbar, Find, multi-column sort, flat filters and reset. Batch formula reads for the visible window. Refresh after commit and clear revoked data. Reuse Phase 2 fixtures.
- **Shared presentation.** Implement host frames, explicit sizing, accessible headers, short text icons and plain-text help. Resolve conditional styles consistently in Canvas, DOM, text fallback and independent plugins. Apply catalog and locale changes while preserving edits. Implement the §6 logo, favicon, palette, selection outline, keyboard focus ring and accessible cell errors.
- **Value states and errors.** Deliver typed clipboard behavior, NULL controls, three-state Booleans, invalid-cell correction and structured preview issues. Test empty text, state filters, mixed-value sorting and NULLs last in both directions.

**Exit test.** Install an independently built field plugin and a minimal test widget declaring a filter input through the documented SDK. Connect one Filters widget to both Table and the test widget. Verify that both results narrow. Test Tree Table separately under §13. Find a match beyond the first page without hiding other rows. Selection drives a card and several buttons. Link a custom date output to the course grid and verify that rapid changes never restore stale results. A revoked plugin cannot run. A bad plugin does not prevent other widgets from opening.

### Phase 4 — Generate and customize applications

- **CI.** Generate and reopen the training application. Check persisted edits, links, access decisions and identical formula names in English and Italian.
- **Generation (§5).** Inspect SQLite definitions, preview authorized conversions and infer entities, fields, references, junctions and child editors. Configure key mappings, labels, candidate filters and navigation. Generate initial definitions once. Verify the business schema and data are unchanged. Block unsafe mappings.
- **Page editor (§6).** Build the three-panel designer with keyboard and pointer editing, desktop and mobile previews, and revision-checked save/discard. Implement built-in templates, duplication, navigation groups, `showInNavigation`, fallback pages and empty states. Validate geometry and remap copied links.
- **Appearance and controls.** Implement standard labels and help, typed or pasted icons, fixed widget slots and entity record and field rules. Configure query controls, defaults and user overrides. Preview NULL, empty text and zero. Check accessible labels and document text in both UI languages.
- **Links and rules (§§6, 9).** Add the Links panel with suggested bindings, type and cycle checks. Deliver the entity Rules panel and field shortcuts, including required and nonblank checks, assignment previews, validation messages and approved constraint corrections. Provide basic field and function autocomplete, validation messages and authorized previews. Preserve invariant formula names.
- **Forms.** Generate create/edit definitions and action bindings using contract fixtures. Flag missing dependencies in preview and keep form actions inactive until Phase 5.

**Exit test.** From a clean training database, generate and customize a linked page without handwritten metadata. Configure the saved minutes total from §9 once and display it in both grid and card. Run the department filter example in §6. Reset the roster and verify the course restriction remains. Move and resize the table, preview it on mobile and discard the draft. Confirm the saved layout returns. Duplicate the page and verify that the copied card follows only its own table. Reopening retains design changes. Generation and edits grant no permissions. Ordinary users see no design controls. Open a permitted unlisted page by link, revoke its grant and verify that the same URL is denied.

### Phase 5 — Complete forms and end-to-end business operations

- **CI.** Run the training journeys end to end. Include an invalid child, concurrent saves, localized data entry and a filtered CSV checked against the authorized grid.
- Localize form controls, summaries and built-in corrections. Test the same invalid entry through form and grid, including a verbatim document correction.
- Deliver the independent form plugin and form-layout editor. Activate the generated form actions from Phase 4. Bind New and Edit to the same reusable definition. Handle defaults, conditional sections, server errors, cancellation, child tables and reference lists.
- Exercise the complete rule sequence on create, inline update, paste and parent-child save. Verify that only authorized corrections appear and a failed commit leaves the draft usable.
- Exercise omitted, explicitly cleared and empty fields on parents and children. Validate `required` and `nonblank` against the final values, including defaults.
- Bind editable and locked form defaults. Guard changes of parent selection during edits and connect save, cancel and delete events to the permitted UI reactions.
- Run the optional instructor fixture in §7. Change department mid-draft and check invalid selections. Test cancellation, atomic parent creation and removal of one instructor while retaining unrelated links.
- Preview draft aggregates, merge edits and deletions, and rerun required formulas inside the save transaction.
- Complete form-only and mixed editing, inline error recovery, the shared destructive confirmation dialog and filtered CSV export. Test draft removal separately from deletion of saved rows. Reuse the grid’s bounded atomic paste path in forms. Finish the reference application.
- Switch between the default and Training duration plugins in the table, card and form without changing stored values. Verify both plugins use the entity’s formatting. Update draft and child styles on edit and restore them on Cancel.

**Exit test.** Preview 525 minutes for lines of 510 and 15 before any insert. Save and verify the same total on the card. Check that 510 minutes triggers both styles in §5. Edit the first line to 480 and confirm that both styles clear in the draft. Delete the second line. Verify a draft total of 480 and a saved total of 525 until commit. Cancel and check that the original styles return. Submit an invalid second child, try to move an unrelated child and resolve a two-user conflict. Verify exact row counts, grants, audit and refresh behavior after each case. Compare a filtered CSV with the authorized grid across pages. Check that hidden fields and rows are absent.

### Phase 6 — Release the MVP

- **CI.** Enable `release.yml` and rehearse a release without publishing. Test the OCI image, offline startup, transfer, upgrades and rollback. Verify that a failed test prevents publication.
- Package the OCI image and document native development startup. Complete portable document export, identity remapping and package review on import. Rehearse operator-managed recovery and rollback using §11.
- Check English and Italian catalog coverage, placeholder consistency, plural forms and offline fallback. Run the two-user localization test in §13.
- Run the §13 MVP checks on a clean container installation. Verify local document export, import into a second instance, principal remapping, unapproved package quarantine and upgrades.
- Publish operator, designer and SDK guides, training example, license decisions and known limits. Include the Training duration example from §7 with TypeScript source, its manifest and a runnable plain JavaScript module that depends only on the public contract. Publish the Tree Table example with its source, manifest, units fixture and steps to build and load it without rebuilding Core.
- Review dependencies, security controls, accessible alternatives and measured resource use. Close authorization, corruption and silent data-loss defects before distribution.

**Exit test.** An independent tester starts an offline instance, generates the training application, grants access, completes the user journeys and transfers the document to a second installation using only the published instructions. Verify that access stays closed until identity bindings and package approvals are reviewed.

## 13. MVP release verification

Use §11 to automate repeatable checks. Keep manual keyboard, focus, usability and independent installation checks in the release review. Record the tested revision, environment, results and any unresolved failures. Before publishing, verify that the full suite passes on the tagged revision and that the release review is complete. Use measured performance budgets and explicit regression cases. No fixed code coverage percentage is required.

| Area | Required evidence |
|---|---|
| Interface language | Check browser detection, saved overrides, independent regional preferences and offline fallback. Exercise singular and plural messages, long labels, keyboard navigation and accessible names in both languages. |
| Regional input and display | Round-trip numbers, percentages, dates, instants and exact integers through grid, open editor, form and paste. Check invalid and ambiguous input, explicit formats, a date near midnight and a preference change during editing. |
| Assignment rules | Check omission, explicit NULL, database defaults, unchanged input, normalization and duplicate target rejection. Reverse two assignments and verify identical results. Verify no chaining, protected fields, one clock and identity per submission, and repeatable previews. |
| Validation rules | Positive duration, reversed dates, duplicate participants, deleting the last child, optional NULL, errors and unavailable dependencies. Submit the same invalid change through a form, grid, paste, SDK and direct command. Verify equivalent outcomes. |
| SQLite messages | Exercise constraints, trigger rejection, busy, read-only and storage failures, deferred commit errors, ambiguous and hidden conflicts, safe retry, unknown outcomes and rollback. Verify field focus, retained drafts, no raw technical text or restricted identifiers, and no success event on failure. |
| NULL and writes | Insert and update with omitted fields, explicit NULL, empty text, spaces, zero and false. Verify defaults, required checks, SDK behavior, Escape, paste, unchanged legacy data and rollback after an invalid child clear. |
| NULL and queries | Distinguish NULL, empty text and invalid cells. Verify sort order in both directions, accessible placeholders, three-state Boolean edits, NULL references and empty versus partial lists. |
| NULL and expressions | Test truth tables and strict equality in browser, server and supported SQL. Check blank text, NULL fallback, empty and all-NULL sums, real zero totals, unknown denials, absent keys and inaccessible dependencies. |
| Legacy exceptions | TEXT “N/A”, empty text, fractional REAL, BLOB, Boolean 2 and NULL. Test unrelated edits, explicit correction, cancelled changes, invalid inserts, required validation, guarded grants and denials, aggregates, sorting in both directions and hidden diagnostics. |
| Field conversion | Mixed SQLite storage classes, STRICT tables, lossless integer and currency handling, NULL versus omitted, invalid Boolean 2, duration round trip and rejection of partial minutes, query and formula parity, safe diagnostics and unchanged business schema |
| SQLite compatibility | Integer, text and composite keys, generated fields, defaults, views, CHECK, UNIQUE, foreign keys, reviewed triggers, non-writable sources and schema drift |
| Confidentiality | Direct HTTP calls, field and row denials, metadata isolation, filters/counts, CSV, joins, error messages, revoked sessions and plugin messages |
| Authorization | Check multiple groups, conditional row and field rules, explicit deny precedence, missing subjects on import and audited owner recovery. Confirm a designer without administrative rights can edit a form but cannot change grants or manager assignments through the API. |
| Schema changes | Add a salary column to employees and review its binding in the designer. An existing employee grant must expose no salary metadata or values through queries, formulas or CSV. Approve read access for one group and verify that other groups and write access remain unchanged. |
| Revocation | Pause a manager’s save before its final permission check. Revoke the manager’s last relevant grant in a second session, wait for acknowledgement, then resume the save. Verify rollback, no stale result or further export data, and no reuse of the old widget capabilities. Repeat with the save committed first and verify that the committed change remains. |
| Reference widgets | Selected cell and editor paste parity, quoted and multiline lists, ambiguous and duplicate labels, unauthorized matches, candidate changes, composite keys, safe navigation and preservation of hidden links |
| Transaction integrity | No early inserts, cancellation, invalid final child, duplicate paste, concurrent drafts, hidden children, rollback including audit |
| Formula names | Switch the designer from English to Italian. Confirm that autocomplete still inserts `TODAY()` and that `ROUND(12.34, 1)` reopens unchanged and evaluates identically. Reject translated aliases in both the editor and server. |
| Expression language | Approved receiver types, malformed or forbidden expressions, rejected array literals, bounded strings, short-circuiting, typed NULLs, decimal ties, time zones, method context restrictions and parity between preview and server |
| Formula results | Missing and ambiguous matches, composite keys, empty sets, NULLs, type errors, complete totals across pages, no per-cell queries, limits without truncation |
| Formula permissions and freshness | Denied filter or total fields, hidden matches, revoked access, stale replies, changed lookup values before Save, tampered totals, policy lookup rejection |
| Errors and focus | Enter `00:00` in a duration field. Verify that the value survives rejection and the correction is announced. Select and focus the invalid cell on a conditionally styled row. Check the icon, outline and focus ring without relying on color in Canvas and DOM. |
| Destructive actions | Check keyboard, toolbar and SDK requests. Clearing a cell leaves the row intact. Reversing a draft removal preserves the relationship. Cancel, Escape and a mismatched document name cause no write. Reject stale or unauthorized targets. Verify a confirmed batch deletes only the named records once. |
| Conditional styles | Test first match per scope, record background with bold field, the 480-minute threshold, Canvas and DOM consistency, child draft edits and cancellation. Reject lookups and clock-dependent styles. Check revoked access, contrast, focus and visible errors. |
| Widget links | Same-entity selection, reverse references, composite keys, multi-selection, multiple sources and targets, empty required and optional inputs, cycles, rapid changes, denied references, all three draft choices and no success event on rollback |
| Widget queries | Partial case-insensitive matches, authorized reference labels, distinct choices, empty values, typed ranges, AND across fields and multiple choices within one field, tied sort keys across pages, previous/next Find, reset, missing parent, stale results and filtered CSV parity |
| Plugin compatibility | Independently packaged table and field, no private imports, one module load per frame/version, no iframe per cell, fallback and disposal |
| Tree Table example | Add a second root to the §7 fixture. Expand Genova by keyboard without another query. Select Centrale, verify its linked card, switch to flat mode, edit staff and return to the same unit. Check one iframe, read-only parent, cycle handling and rejection of an incomplete result. |
| Training duration (§7) | From `08:30`, add 15 minutes three times. Cancel leaves 510 stored minutes. Repeat and save `09:15` to store 555. Check the 8-hour preset clears emphasis, `27:30` and `08:07` round-trip through typing and paste, and `08:60` and `00:00` leave storage unchanged. |
| Titles, icons and help | Round-trip typed and pasted icons and plain-text help through document transfer. Check missing glyphs, shared labels, touch and keyboard access, one help control per grid column, accessible names and revocation. |
| Page layout | No overlap or out-of-bounds placements, hidden headers, keyboard resizing, reading order, narrow stacking and return, draft preservation, stable slots for hidden widgets, stable links, one-time generation, save and discard, navigation permissions and preview parity |
| Page access | Listed and unlisted grants, hidden navigation actions, mixed group rules, denied runtime metadata and direct API calls, empty sidebar groups, default fallback, no listed pages, active draft revocation, stale responses, browser history and reconnect |
| Usability | Keyboard-only workflow, focus across iframes, clipboard in grid and editor, readable validation, narrow viewport and accessible record form |
| Operations | Restart, clean installation, offline use, document portability, failed migration rollback, missing package or unsupported version |
| Release packaging | Reproduce the pull-request checks locally. Inspect a dry run for version agreement, tested OCI image, pre-release benchmark, checksums, SBOM and release notes. Confirm that a failing test or mismatched tag stops publication. |

**Two-user localization test.** Have two users with equivalent permissions open the same training document. Choose English with `en-US` for one user and Italian with `it-IT` for the other. Enter the same course date through the grid and the form in turn. Verify identical canonical API and SQLite values, formula results and document time zone. Trigger the same validation failure in each session. Check localized controls and built-in errors, unchanged document labels and custom corrections, and no cross-session preference changes. Switch the English session to Italian regional formatting alone and verify that the interface remains in English.

**Provisional sizing exercise.** Once paged reads and concurrent writes are available, establish a baseline before the MVP. For that baseline and each release, benchmark a fixture with 100,000 rows, 20 columns and 10 concurrent sessions on a documented modest server. Record cold and warm page load, p95 query and save latency, server memory, browser memory, scroll behavior and busy errors. Require bounded DOM/frame counts, no full-table transfer for ordinary browsing and no lost updates. Set release budgets from these measurements. The Phase 0 browser exercise used 1,000 synthetic read-only rows and bypassed SQLite. Its timings and heap observations cannot establish server capacity.

**SQL fixture check.** The business schema in §2 was executed against SQLite 3.55.0 with foreign keys enabled. Separate transactions tested a reversed date range, duplicate enrolment, zero minutes and missing employee. Each left zero courses and zero enrolments after rollback. A valid transaction left one course and two enrolments. This tests the sample schema and rollback semantics only. The Phase 0 review records separate adapter and SDK tests on Node.js 24.24.0 with embedded SQLite 3.54.1, including repeated rollback cases. Production authorization and concurrent editing remain open.

## 14. After the MVP

### Release assignments

The MVP column summarizes §§1–13. Later columns show additions only. A dash means no new work is assigned in that area. Update this table and the corresponding acceptance test together when moving a feature. Candidates and feasibility studies are listed separately below.

| Area | MVP · Phase 6 | 1.0 · First stable release | 1.1 |
|---|---|---|---|
| Identity and access | Local accounts, groups, password reset, owner recovery, document-scoped design, explicit field approval and immediate revocation (§8) | Generic OIDC providers, explicit account binding and a local recovery path if the provider is unavailable | — |
| Rules and storage | Blocking business validations, small expression registry, single-pass assignments, built-in codecs | Non-blocking validation warnings and additional built-in date, time and decimal codecs | — |
| Widgets and records | Table, card, form, filters, buttons, Markdown and field plugins. Experimental Table row model and official Tree Table example (§7) | Production Tree Table with lazy loading and permission-aware hierarchy queries (§10) | — |
| Designer | One-time generation, one responsive grid, built-in templates, Links panel | — | — |
| Search and views | Find, search, flat filters, sort and temporary user changes | — | — |
| Presentation | Nubbist logo and favicon, default palette, accessible feedback, destructive confirmations, short text icons, plain-text help and entity styles | — | — |
| Row import | Clipboard paste into editable fields | Shared CSV and TSV import wizard | XLSX import from one selected worksheet and reusable import profiles for CSV, TSV and XLSX |
| Table export | Filtered CSV and clipboard copy | Configurable CSV, TSV and single-sheet XLSX with built-in formats | Multi-sheet XLSX export |
| History | Transaction audit of direct changes with optional retained differences | Record history view over authorized audit entries | — |
| Operations | Local SQLite document transfer and operator-managed backup and recovery | Manual local backups, verification and restore | — |
| Integration | Public widget SDK, internal HTTP routes, local actions and UI refresh | Documented integration API with scoped service accounts | — |
| Interface and support | English and Italian UI, invariant formula names, keyboard and accessibility checks, installation instructions and core guides | — | — |
| Distribution | OCI image, Podman Quadlet example and native development startup | Published native release archive | — |

**1.0 priorities.** Keep the MVP page layout and promote Tree Table to a supported widget. Focus on account access, validation, record history, data exchange, manual recovery and a scoped integration API. Version 1.1 builds on the 1.0 import wizard, export service and permission checks.

### Additional 1.0 acceptance checks

- **Compatibility.** In CI, upgrade a supported 0.9.x instance and its training document. Verify data, permissions, widget compatibility and rollback. Add contract tests for the documented integration API as the baseline for later stable releases.
- **Native distribution.** Install the published native archive on a clean host. Check offline startup, first-owner setup and document transfer with the OCI installation. Include both artifacts in the §11 release checks.
- **Tree Table.** Verify lazy loading and stable paging within each sibling group. Apply a linked filter, search for Olbia and verify the visible path through Sardegna and Sassari. Hide Liguria while keeping Genova readable. Genova must appear as a root without revealing Liguria. Revoke a visible branch and check cached rows, child indicators, counts and links. Move a station and verify that only its parent changes. Reject indirect cycles through edits, paste and import, including a cycle through a hidden unit. Verify restricted deletion and rollback.
- **Identity and validation.** Test explicit provider binding and recovery during a provider outage. Verify that an amber warning with explanatory text permits Save while a failed mandatory rule displays the §6 error indicator and blocks it.
- **Record history.** Show only retained, authorized entries for the selected record. Check revocation, expired details and key reuse. Omit entries whose association with the current record cannot be established. Table-wide historical versions remain a separate proposal.

### Additional built-in codecs in version 1.0

Extend the built-in codec registry with additional date patterns, time units and exact decimal text representations. Require explicit format selection. Repeat the §5 compatibility and round-trip tests for each new mapping, including precision loss and incompatible existing values.

### Table export in version 1.0

Keep clipboard copy and authorized CSV export in the MVP. In 1.0, give the table widget, `org.nubbist.buttons` and custom widgets one public SDK action, `exportData`. The table opens a dialog. Designers can also configure a button that downloads a predefined report in one click. Use the same query and conversion service for CSV, TSV and single-sheet XLSX. Keep the privileged SQLite document transfer in §4 separate.

**Default behavior.** Export rows matching the current search and filters in the current sort order across all pages, with visible columns in widget order. Preserve required page and linked-widget filters. Offer selected rows or all accessible rows within the configured source scope. Let users choose visible, custom or all accessible columns. Check the selection, filters, order, fields and reference lookups on the server against current permissions. A widget cannot widen its scope by changing export options.

| Choice | Presentation mode (default) | Data mode |
|---|---|---|
| Purpose | Readable reports | Data exchange and reimport |
| Headers and order | Field labels and widget order | Source column names and entity order by default. Use unit-specific semantic IDs for converted values. |
| References | Authorized display labels and joined labels for lists | Authorized keys, with composite keys and lists serialized as JSON |
| Calculated fields | Include visible results | Exclude by default, allow explicit selection |
| Formatting | Use built-in number, date and elapsed-time formats. Keep the worksheet layout simple. | Keep canonical values and minimal formatting |

**Example button configuration**

```json
{
  "type": "exportData",
  "source": "course_participants",
  "format": "xlsx",
  "mode": "presentation",
  "rows": "filtered",
  "columns": "visible",
  "filename": "participants.xlsx"
}
```

Here `course_participants` identifies the roster widget linked to the selected course. If no course is selected, disable the button and reject a direct request without the required parent. Never substitute the entire enrolment table.

**Conversion and delivery**

- As in MVP CSV (§10), leave NULL blank in presentation exports and XLSX. Warn that blank cells can lose the distinction between NULL and empty text. Never export the on-screen placeholder. In 1.0 CSV and TSV data mode, offer a configurable NULL token such as `\N`. Reserve a backslash followed by letters for the token. Prefix any non-NULL text starting with a backslash with one extra backslash. For example, literal `\N` becomes `\\N`. An empty field can then represent empty text.
- Write typed numbers, booleans, dates and datetimes. Preserve leading zeros and large identifiers as text. Use text when a numeric value would lose precision. In presentation mode, 510 stored minutes decode to 30,600 seconds. Write `30600 / 86400` with format `[h]:mm` so Excel displays 08:30 and can sum it. Data mode exports `durationSeconds` as 30600 for reimport.
- Export Nubbist formula results as values. Write user-supplied strings as literal text in XLSX and protect CSV and TSV against spreadsheet formula injection. Write URLs as plain text. Never use a hidden key as a fallback for an unavailable label.
- Use the standard semantic mapping for custom fields. When no built-in display format applies, identify the fallback in the dialog before export.
- Stream rows with bounded memory. Run large exports in the background within the existing service. Restrict temporary files to the requesting user, recheck access before download and discard expired or failed output. Report limits without silently truncating data.

**1.0 exit test.** Export a filtered roster spanning multiple pages from both the table and the button. Confirm that a 510-minute cell displays 08:30 in presentation XLSX without transferring the grid’s amber background or bold text. Compare row order, selected columns and reference labels. Repeat with selected rows and data mode. Verify a restricted user receives no forbidden fields, keys or rows. Check literal formula-like text, identifier `00123`, a duration of 1,650 minutes displayed as 27:30, a custom field using its standard semantic value and access revoked before download.

### Common data import wizard in version 1.0

A data import writes rows into one existing, writable entity. It never creates or alters business tables. The MVP keeps clipboard paste, CSV export and the separate SQLite document transfer process in §4. Version 1.0 adds CSV and TSV readers. Version 1.1 adds an XLSX reader to the same wizard.

**Implementation.** Each reader produces headers, cell values, source coordinates and conversion warnings. A shared import service uses the storage mappings in §5, field parsing and reference resolution in §7 and the server write path in §9. Treat data-mode exports as semantic values. For external files, confirm source units before conversion and encode once at the database boundary. Keep file parsing outside the write transaction. Limit input bytes, expanded bytes, rows, columns, cell size and processing time. Reject files that exceed the atomic batch limit before writing. Discard temporary data after completion, cancellation or expiry.

1. **Select the source.** Choose the file, header row and destination entity. Preview the parsed rows. Allow delimiter and encoding correction for text files.
2. **Map fields.** Suggest matches by name. Let the operator confirm mappings, ignore columns and choose date and number conventions. Exclude generated columns and read-only destinations from writes. Allow immutable keys for matching on update. Treat synchronized replicas as read-only if synchronization is introduced later.
3. **Resolve references.** For example, map an employee spreadsheet’s Department column to `employees.department_id` using `departments.name`. Reuse the §7 resolver and candidate rules. Require one authorized match per token and flag unresolved, duplicate or ambiguous values at the original row and column.
4. **Choose a mode and blank-cell policy.** Map each empty cell to NULL, empty text for text fields, or omission. Apply §9 to omitted fields. On insert, apply configured application defaults and assignments before SQLite defaults. On update, preserve the current value unless an authorized assignment changes it. When CSV or TSV token mode is enabled, match the exact NULL token first, then remove one leading backslash from escaped text. In this mode, default blank cells in text columns to empty strings. With token mode off, treat token-like strings literally. Preview the resulting changes before submission.
5. **Preview changes.** Apply the same defaults, assignments, validators and friendly errors as interactive edits. Show inserts, updates, unchanged rows and errors. Allow review of authorized field changes. Report conversion errors, duplicate input keys and failed validations without exposing hidden matches. Block confirmation while errors remain.
6. **Confirm and commit.** Bind the preview to the input, mapping and row versions. Recheck permissions, references and versions, then recompute assignments and validation on the server. Mark server-generated audit timestamps as provisional. Require a new preview if the proposed business changes differ. Commit the entire accepted batch and its audit entries in one transaction. Roll back on any failure. A cancelled or failed import leaves no business changes or queued deliveries.

| Mode | Match behavior |
|---|---|
| Insert | Create new records only. A conflicting key fails the import. |
| Update | Update exactly one authorized match per row. An unmatched row fails the import. |
| Upsert | Update an authorized match or insert a new row when permitted. A hidden or forbidden match must never be overwritten. |

For Update and Upsert, select a declared primary key or unique constraint and supply every component with a non-NULL value. Reject duplicate input keys. Apply normal create and update permissions independently. Never delete records missing from the source file.

**1.0 exit test.** Import the same training data from CSV and TSV. Verify identical field conversions and department references. Match enrolments by the composite key `(course_id, employee_id)`. Round-trip NULL, `""`, literal `\N` and a leading backslash with the token option enabled. Test all three modes, omitted fields, duplicate input, a hidden match and a concurrent edit after preview. Force a constraint failure on the last row and verify complete rollback.

### Integration API in version 1.0

Accept inbound requests through a documented integration API. Document the supported API operations separately from the internal host routes in §10. Scope service accounts to approved operations and reuse the query and command services. Test an authorized request, a denied field and a revoked account. Apply the same validation, transaction and audit rules as for interactive users.

### Local backup and restore in version 1.0

- **Scope.** Support manual local backups of individual documents and the full instance. Keep the §4 SQLite document as the snapshot core. Include `home.sqlite`, all documents, installed packages, configuration and a versioned checksum manifest in a full archive. Keep deployment secrets and encryption recovery keys separately recoverable.
- **Consistency.** Use SQLite’s online backup API for each database. Briefly pause writes across the instance while capturing a coordinated set of databases and assets. Resume writes before compression. Publish only verified, complete sets. Preserve a pre-upgrade snapshot.
- **Administration.** Restrict backup and restore to explicitly authorized administrators. Provide verification, download and failure reporting. Audit operations. Allow restoration as a new document and require confirmation before replacing an existing one. Provide an offline command for full instance recovery.
- **Release test.** Restore an individual document and a full instance on a clean host. Verify data, users, permissions, packages and configuration. Invalidate old sessions. Test a corrupt archive and an interrupted local backup. Preserve the last verified recovery point on failure.

### XLSX import, reusable profiles and multi-sheet export in version 1.1

- **Workbook selection.** Choose one worksheet, a range and a header row. Display the sheet name and original Excel cell addresses in errors. Warn about merged cells or ambiguous headers. Require explicit mapping before committing.
- **Cell conversion.** Respect the workbook’s 1900 or 1904 date system. Apply the 1.0 blank-cell policy to workbook blanks and preview the decision. Preview typed numbers, dates, times and booleans. Offer text conversion for identifiers and flag potential loss of leading zeros or precision. Never invent missing digits.
- **Formulas and content.** Never evaluate workbook formulas, run macros or follow external links. Flag formula cells and require explicit acceptance of cached results, which may be stale. Block mapped formulas with missing or error results until corrected or excluded. Ignore charts, images and decorative formatting.
- **Import profiles.** Save reusable mappings in `_nubbist_imports` in the document. Include format, sheet or range, headers, target entity, field and reference mappings, matching key, mode, empty-cell rules and parsing conventions. Store neither input rows nor credentials. Recheck bindings and the current operator’s access on each run. Changed headers or schema require review. Always show a preview before writing.
- **Multi-sheet export.** Combine several tables or configured widget views into one workbook, one worksheet per source. Reuse the 1.0 export settings and permission checks independently for each sheet. Create unique, valid worksheet names. If a required source is unavailable or access is denied, fail the export before releasing the file.

**1.1 exit test.** Import a Courses worksheet into the §2 schema. Map the text `00123` to `title`, a department label to `department_id` and dates to `starts_on` and `ends_on`. Supply a stable integer `id` for Upsert. Verify that the title retains both leading zeros. Verify both date systems, cached and missing formula results, file limits and stale mappings. Reuse an Upsert profile twice without duplicate rows. Export Courses and Enrolments as two sheets. Verify that each preserves its own filters and authorized columns. Revoke access to one source and confirm that no partial workbook is released.

### Candidates and unassigned work

| Status | Scope |
|---|---|
| Candidates awaiting a decision | External SMTP email for 1.0 and one-way table synchronization for 1.1. Neither is required to ship its candidate release. |
| Unassigned after the scope review | Advanced filters and personal views, richer formulas and editor tools, advanced XLSX presentation, scheduled backup and outgoing webhooks. See the proposals below. |
| After 1.0, version unassigned | Optional administrator-installed TypeScript extensions for trusted server-side formula functions. |
| Unassigned widgets and files | Card list and chart plugins, basic print templates and attachments. |
| Unassigned designer tools | Single-level layout containers, modal forms and drawers, mobile overrides, reusable page templates, creating a record from a reference picker, visual link overlay and diagnostics. |
| Unassigned presentation and storage | Conditional emoji icons, color scales, data bars, conditional styling in presentation XLSX and optional cloud storage integration. |
| Later design and interaction work | Formula-based descriptions with authorized dependencies, drag-and-drop ordering using an explicit position column, drag-and-drop reparenting in Tree Table, hierarchical reference pickers, nested layout containers, bidirectional selection, borders and other advanced styles. |
| Later data and search work | Bulk cleaning, correction suggestions, explicitly tolerant aggregates, trusted custom codecs, assisted data and schema migrations, global search across authorized entities and documents, SQLite FTS5 and faceted search. |
| Later interchange | ODS import and export, Excel report templates, JSON import, multi-worksheet relational imports and scheduled imports. |
| Later automation and identity | Advanced cross-record and event automation, state transitions through named actions, scheduled notifications, actions and webhook delivery, and optional group synchronization. |
| Deferred translation | Document internationalization through optional translations keyed by stable object IDs and property names, with the original text as fallback. Consider multilingual record content separately. |
| Deferred sharing | Individual record sharing, including direct grants for a record or its fields, a sharing dialog, delegation, revocation and protection against deleted or reused keys. Existing row and field policies remain in the MVP. |
| Future proposals detailed below | AI Assistant and MCP server, simple automations, n8n nodes, expanded self-hosting and reference documentation, tutorials and guides, accessibility improvements, database table history, corporate branding and light/dark themes. |
| Evaluate on demand | JSON-backed reference lists, legacy XLS import, calendar, map and Kanban packages, visual SQLite schema design including table generation from files, advanced reporting and stronger isolation for untrusted field plugins. |

Keep a single-service deployment, portable documents and the external schema workflow available as features grow.

### Unassigned backlog from the scope review

These features have no target version. Their checks apply when the corresponding feature is scheduled. Keep the existing single-card widget, responsive stacking, built-in templates, Links panel and basic conditional styles available throughout.

#### Designer, formulas and query tools

- **Designer.** Revisit automatic regeneration with preservation of edits, design undo/redo, automatic height and layout reflow, widget styling controls, richer help placement, appearance overrides and a searchable emoji picker only when a specific workflow needs them.
- **Formatting.** Consider widget-specific overrides, additional text styles, related-record and aggregate conditions and clock-driven refresh. Keep system feedback visible and test restricted dependencies.
- **Formulas.** Defer the evaluation of local `const` bindings and restricted arrow expressions, list literals and methods, `PLUCK`, `UNIQUE`, advanced math, text and calendar operations, additional conversions and aggregates, storage diagnostics in formulas and richer editor assistance. Keep SQL translation limited to operations that require database evaluation.
- **Filters.** Consider a visual editor for nested AND/OR groups. Verify grouping and precedence across pages while preserving fixed and linked restrictions.
- **Saved personal views.** Store named search, interactive filters, sort order, column visibility, order and widths in `home.sqlite`, keyed by user, document and widget instance. Keep the shared design unchanged. Recheck fields, privileges and live link inputs when applying a view. Flag obsolete conditions for review before showing results. Never save access rules or linked selection values as personal overrides.
- **Relative dates.** Add Today, Last month and Next 7 days. Resolve boundaries in the configured document time zone and refresh them when the date changes.
- **Find and Replace.** Preview matching editable cells in the current result. Permit replacement only through the usual bounded batch command with fresh permissions, versions, conversion, validation and audit. Roll back on failure. Skip read-only fields and report unsupported operations.
- **Exit test.** Two users save different views of the same grid. Changing one view leaves the other intact. Revoke a field permission and confirm that a saved view cannot recover it. Check a date boundary and verify that an invalid replacement leaves the whole batch unchanged.

#### Advanced XLSX presentation

Consider frozen headers, Excel filters, richer formats, hyperlinks and an optional `exportValue` hook for custom field presentation. Run such a hook inside the application widget on bounded batches of authorized values. Validate returned scalars and formats. Use built-in conversions when the hook is unavailable. Test custom formatting and fallback without exposing protected values. Conditional formatting is covered below.

#### Scheduled local backup

Build on verified manual backups. Add schedules, configurable retention, history and failure notifications. Exercise interrupted runs and cleanup, always preserving the last verified recovery point.

#### Outgoing webhooks

Keep delivery independent of the inbound integration API. If added, suspend pending deliveries after restore until reviewed.

- **Triggers.** Support record creation, update and deletion, successful form submissions, named actions and manual requests from `org.nubbist.buttons`. Allow an optional formula condition. For updates, `record` holds the prior values and `newRecord` the proposed values. A form submission produces one event for the whole form.
- **Configuration.** Store event definitions, conditions and JSON field selections in `_nubbist_webhooks`. Require administrator-approved destinations and explicit permission to export the selected rows and fields. Keep credentials outside the document. On import or restore, suspend delivery until an administrator reviews the configuration and any pending events. Retry delays are part of delivery. User-scheduled webhook runs remain unassigned.
- **Delivery.** Write each event to `_nubbist_outbox` in the same SQLite transaction as the change. After commit, the existing server sends the JSON payload by HTTPS POST. Log outcomes, retry transient failures with increasing delays and allow manual retry. Reuse the event ID across attempts so receivers can detect duplicates.
- **Release test.** A rejected form queues nothing. A saved parent with two children queues one submission event for a single form subscription. An unavailable endpoint leaves the save intact. Restart the server and verify that the pending event is retried with the same ID and only permitted fields.

#### Card lists, charts and printing

Build card list and chart plugins on the public widget SDK. Add basic print templates for authorized results. Compare a card list, chart and printed view with the same filtered grid, including a user who can see only one department.

#### Attachments

Apply record permissions to file access. Include attachment content in document transfers, document snapshots and full backups. When files are stored separately, package them with a manifest. Test a transfer and restore on a clean host. Revoke access to a file and verify that an old link cannot retrieve it.

#### Page layout extensions

- **Containers.** Let the host group widgets into rows, columns, tabs, sections and collapsible sections. Support modal dialogs and drawers for temporary forms or details. Keep containers one level deep. Preserve widget identities, linked selections and drafts when switching tabs. Restore focus when an overlay closes and guard unsaved changes.
- **Mobile overrides.** Let designers customize narrow-screen placement and order. Default to MVP stacking and reuse the same widget instances, settings, links and permissions across screen sizes.
- **Reusable templates.** Let designers save an existing page as a template. Create fresh instances and remap internal links on use. Review missing source bindings and packages before publishing.
- **Verification.** Switch between an employee’s details and training tabs, open a linked form in a drawer and resize to mobile. Verify selection, draft contents and focus. Reuse the page template and check that the new page has independent links and no additional grants.

#### Creating a referenced record from a picker

Offer *Create new…* only when the field configuration and target permissions allow it. Open the target entity’s creation form in a modal or drawer. Preserve the source draft. After the target is saved, recheck eligibility and select its committed key when permitted. Cancelling the target form leaves the selection unchanged. Explain that a separately saved target remains if the user later cancels the source form. Never create missing records automatically during paste or import. Test a successful creation, cancellation of the source draft and loss of permission before the new key is selected.

#### Visual link overlay and diagnostics

Add *Show links* in design mode. Draw labeled arrows on the existing page and provide the same information as a keyboard-accessible list. Selecting a connection opens its existing Links panel. Show the source and destination, mapping, required status and safe reasons for an empty or blocked target. Respect preview permissions and omit restricted values. Use the same stored links as the MVP.

**Verification.** Trace the course selection to its card, roster and buttons. Identify a missing required department and a broken mapping from the overlay or list. Confirm that runtime users cannot open diagnostics.

#### Extended conditional styles

Add conditional emoji icons, color scales and data bars through the shared resolver. Use typed or pasted icons as in §6. A conditional icon accompanies the record or cell value and leaves the static heading icon unchanged. Use labeled thresholds or an explicit numeric range. If a range is derived from data, calculate it over the authorized filtered result across all pages. Keep the value readable alongside any visual cue.

Include supported conditional formatting in presentation-mode XLSX exports. Write the resolved appearance at export time, independent of the current selection, focus and transient validation states. Preserve readable values when a visual effect is unsupported. Do not embed Nubbist expressions, protected inputs or hidden helper columns. Keep data-mode exports free of conditional decoration.

**Verification.** Export the same roster in both modes. Verify that only presentation mode preserves the amber background and bold duration for 510 minutes. Check that the workbook reveals no formatting differences caused by denied inputs.

#### Optional cloud storage

Build on verified local backup and restore. Support optional encrypted off-site backups and remote document import and export through an administrator-configured destination. Prefer optional tools such as Restic and rclone. Keep provider credentials outside documents. Store active SQLite files on local disk, outside synchronized directories. Keep local recovery available without cloud access.

**Verification.** Interrupt an upload, confirm the last verified backup remains usable and restore locally while the remote destination is unavailable.

### Candidates awaiting a release decision

- **External SMTP email (candidate for 1.0).** Assess it separately from outgoing webhooks. Keep credentials at instance level and check recipient access. Defer email if it requires the unassigned delivery queue.
- **One-way table synchronization (candidate for 1.1).** A master document publishes selected rows and fields to multiple read-only replicas in the same instance. Allow local references to replicas. Import changes only at the source. Confirm deletion and access revocation behavior before implementation.

### Formula language evaluation, release unassigned

Evaluate local `const` bindings and restricted arrow expressions for bounded in-memory lists. Require static dependency tracking, lexical scope, type checks and work limits. Keep database queries inside the existing query service. Defer these conveniences if they would require a general code runtime.

### Administrator-installed TypeScript extensions after 1.0, release unassigned

Provide an optional way to reuse organization-specific business calculations. A developer writes a TypeScript module and publishes a prebuilt server package. An administrator installs and approves it on the Nubbist host. A designer can then call an approved function by name from an allowed formula context. Ordinary documents continue to work without any server extensions.

**Example.** A training office wants to count started 45-minute teaching periods. The extension implements a typed calculation over the canonical seconds in §5.

```ts
export function teachingPeriods(durationSeconds: number): number {
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 0) {
    throw new RangeError("Expected whole nonnegative seconds")
  }
  return Math.ceil(durationSeconds / 2700)
}
```

Register this export as `training.teachingPeriods`. A designer enters `training.teachingPeriods(record.durationSeconds)`. For 510 stored minutes, Nubbist supplies 30,600 seconds and displays 12 periods. The module name is a registered namespace, never a dynamic import.

**Installation and trust**

1. Require an explicit server installation step controlled by the deployment administrator. Keep the executable package in an operator-managed location outside document files, browser assets and the widget package cache. Browser widget approval and document design rights confer no server installation rights.
2. Review the package and dependencies. Verify its manifest, compatible extension API version, exact package version and digest. Register namespaced exports with typed signatures, documentation and allowed contexts. Reject collisions and attempts to replace built-ins. An authorized instance administrator enables the installed version for specific documents. Audit installation, approval, upgrades, disablement and removal.
3. Treat installed modules as trusted server software. A function signature cannot sandbox arbitrary TypeScript. The first extension API accepts deterministic, synchronous, side-effect-free calculations over supplied values. Give functions no database, filesystem, network, credential or request handles through the API. Apply operating-system isolation and resource limits to the execution process. Do not load untrusted code or rely on type checking for isolation.

**Evaluation.** Begin with calculated display fields and record validation. Resolve the saved function binding on the server, check the document’s approval, validate input types and pass only authorized values. Propagate NULL without invoking a function that requires a non-NULL argument. Allow explicit nullable signatures. Check returned types and size. Use server evaluation for previews, batch visible rows and recheck required validations on Save. Bound execution time. Surface a safe error on failure and block dependent writes if validation cannot run. Keep extension functions out of access rules, SQL compilation and storage codecs. No extension code is sent to browsers.

**Portability and removal.** Record required package IDs, exact versions, digests and function bindings in document metadata. Store instance approvals in `home.sqlite`. Import and restore never install or activate server code automatically. Require local approval after a transfer or restore. If a dependency is missing, incompatible or revoked, mark affected displays unavailable and block operations that require it. Keep independent pages and operations usable. Invalidate cached results on revocation and check compatibility before switching versions. Retain the previous approved package for deliberate rollback.

**Exit test.** Install a sample extension and compare preview and server results. Verify rejection of an unapproved package, an unauthorized document, invalid input, a policy call and a mismatched digest. Exercise timeout, revocation and rollback. Import into a clean instance without the extension and confirm that no code runs, related validation cannot be bypassed and independent pages still work.

### Later storage conversion and migration proposals

Offer a bulk cleaning wizard with reviewed correction suggestions and explicit confirmation. Evaluate tolerant aggregates such as `SUMVALID` that skip incompatible values by request and disclose how many values were skipped. Keep ordinary aggregates strict.

Evaluate developer-provided codecs under separate server-side approval. Installing a field widget never authorizes executable conversion code on the server.

**Physical migrations.** During the MVP and 1.0, use external SQLite tools and the maintenance procedure in §4 for rewriting business values or changing declared column types. A future database administration wizard may automate reviewed migration steps. Keep it separate from the application designer. For example, changing the unit of existing stored minutes to seconds requires rewriting values to preserve their meaning. Converting employee names to foreign keys requires explicit resolution of missing or ambiguous names.

Require database administration privileges, a verified backup, a complete conversion preview and a dependency review. Preserve keys, constraints, indexes, views and triggers when rebuilding tables. Run changes transactionally where supported, verify row counts, integrity and foreign keys, then revalidate entity mappings, rules and widget bindings before reopening. On failure roll back or recover from the verified backup.

### Future proposals, release unassigned

These proposals extend the roadmap without changing the MVP exit criteria. Consider each independently. Keep the core application usable offline with all external integrations disabled.

#### AI Assistant and MCP server

- **AI Assistant.** Limit the assistant to the current user’s permissions. Let a designer ask how a page works, draft a formula or suggest a form from the authorized schema. Show the proposed changes and the affected objects before applying them. Use the existing formula validator and design preview. Keep function names and syntax identical in every language (§9). Make model access opt-in. Show what context would leave the instance and require explicit approval before sharing record values with an external provider.
- **Model Context Protocol (MCP) server.** Let approved external clients discover permitted entities and fields and query bounded result sets through the integration API. Start with read-only tools. Consider named actions separately, with explicit confirmation and the usual command checks. Support the MCP server independently of the built-in assistant.
- **Verification.** Ask both clients about a restricted field in the training application. Neither may reveal its name or values. Revoking access must block the next request. Discarding an assistant proposal must leave the document unchanged.

#### Simple automations and n8n nodes

- **Simple automations.** Offer a rule editor with one trigger, an optional formula condition and one named action. For example, in a training register extended with a tasks table, create a follow-up task when a new enrolment exceeds 480 minutes. Show the execution identity and a preview. Queue work in the same transaction as the change and run it after commit. Recheck permissions, prevent recursive runs, deduplicate retries and show run status. Keep advanced workflows separate.
- **Nubbist nodes for n8n.** Add a trigger node once approved webhook events exist. Use the integration API for an action node to list, fetch, create or update records and invoke permitted named actions. Use the integration API with scoped service accounts. Expose the event ID so workflows can detect duplicate deliveries. Support pagination, typed field mapping, composite keys and useful validation errors. Keep credentials in n8n. Publish a sample workflow using the training document.
- **Verification.** A rejected form starts no automation. Replaying a committed event with the same ID creates only one follow-up task. An n8n connection restricted to one department can retrieve and update only authorized rows and fields.

#### Self-hosting instructions, tutorial, guides and reference documentation

- **Self-hosting.** Expand the installation and recovery instructions in §11 into tested walkthroughs for rootless Podman with Quadlet, Docker and native Node.js. Cover storage ownership, HTTPS, first-owner setup, upgrades, rollback, backup, restore and troubleshooting. Identify the versions and deployment options covered by each walkthrough.
- **Tutorial and guides.** Walk a first-time designer through the training application in §2 from SQLite import to a working form, linked grid and permission test. Provide separate task guides for end users, designers, administrators and plugin developers.
- **Reference.** Publish a searchable, versioned reference for configuration, field types, formulas, permissions, the widget SDK, integration API and any released webhook events. Include runnable examples and an offline edition.
- **Verification.** Have a new operator install and recover an instance on a clean host and a new designer complete the tutorial using only the published material. Run the reference examples against the matching release.

#### Accessibility

Extend the keyboard, focus and accessible naming checks in §§6–7 and §13. Target WCAG 2.2 AA across the shell, designer and official widgets. Test screen reader navigation through the virtualized grid and iframe boundaries, keyboard alternatives to dragging, zoom and reflow, visible focus, contrast, reduced motion and error announcements. Publish accessibility requirements and a test checklist for third-party widgets.

**Verification.** Combine automated checks with manual keyboard and screen reader tests. Select a course, edit an enrolment, correct an invalid value and confirm the save without a pointer. Check that the active row, column, value and error are announced and focus returns predictably.

#### Database table history

Extend the 1.0 record history view with optional change tracking for selected SQLite tables. Let an authorized user browse a table’s timeline, filter by time, operation or actor, group changes by transaction and compare retained versions of a row. Include insertions, updates and deletions. Distinguish a deleted row from a later insertion that reuses its key.

Configure tracked fields and retention per table. Record changes atomically with the write. Require history access and enforce current row and field rules. Withhold an old or deleted version when its visibility cannot be established. Document when tracking began and any gaps. The audit log in §10 covers direct Nubbist changes. Evaluate SQLite-level capture separately for external writes, triggers and cascades before claiming complete coverage.

**Verification.** Exercise a multi-row transaction, rollback, deletion, key reuse and retention expiry. Verify that rolled-back edits leave no history and revoked access hides previously visible details.

#### Corporate branding and light/dark themes

Let instance administrators choose corporate colors and upload a local logo with alternative text. Offer light, dark and system modes as user preferences. Expose the §6 brand colors and a `--brand-logo` property backed by an approved local asset. Keep the action, selection, focus and feedback properties under application control. Provide contrast-tested defaults for each mode. Support separate logo variants for light and dark backgrounds. Accept validated settings only and keep arbitrary CSS disabled.

Pass resolved theme values through the SDK to sandboxed widgets. Apply the same palette to DOM and Canvas rendering, including focus and selection indicators. Preserve the style precedence in §5. Keep branding in instance settings so a transferred document adopts the destination organization’s identity.

**Verification.** Switch themes with a draft open. Check the logo, text contrast, conditional colors, focus, selection and error indicators in the shell, grid and form. Try a corporate palette close to the danger color and verify that the final destructive button, error messages and focus ring remain distinguishable. Verify that restoring defaults removes the custom branding without changing document data.

### Technical references

- SQLite’s [result codes](https://sqlite.org/rescode.html), [transaction behavior](https://sqlite.org/lang_transaction.html) and [deferred foreign keys](https://sqlite.org/foreignkeys.html#fk_deferred) guide the adapter’s error translation and recovery tests.
- [Unicode Emoji (UTS #51)](https://www.unicode.org/reports/tr51/) is a reference for the optional future picker.
- Microsoft’s [spreadsheet formula documentation](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/working-with-formulas) and [Excel date systems](https://support.microsoft.com/en-us/excel/date-systems-in-excel) inform XLSX conversion and preview.
- [Grist widget API](https://support.getgrist.com/widget-custom/) and [Frappe metadata and forms](https://docs.frappe.io/framework/user/en/basics/doctypes) provide the functional references.
- [SQLite storage classes and affinity](https://www.sqlite.org/datatype3.html), [STRICT tables](https://www.sqlite.org/stricttables.html) and [schema changes](https://www.sqlite.org/lang_altertable.html) inform field mappings and migration boundaries.
- [SQLite schema inspection](https://sqlite.org/pragma.html), [table constraints](https://www.sqlite.org/lang_createtable.html), [foreign keys](https://www.sqlite.org/foreignkeys.html) and [row identity](https://www.sqlite.org/rowidtable.html) inform import and editing.
- [SQLite defensive configuration](https://www.sqlite.org/security.html), [WAL](https://www.sqlite.org/wal.html) and [online backup](https://www.sqlite.org/backup.html) inform operations.
- [Node SQLite](https://nodejs.org/api/sqlite.html) and [Glide custom cells](https://docs.grid.glideapps.com/api/dataeditor/custom-cells) are the prototype API references.
- [MDN iframe sandboxing](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe), [cross-window messaging](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage), [OWASP authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) and [password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) are security review references.
