import { z } from 'zod'

const name = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0'))
// Each field must fit alongside another in a browser login or password change.
export const credentialFieldBytes = 16 * 1024
function fitsInput(value: string) {
  return (
    !/[\r\n]/.test(value) &&
    new TextEncoder().encode(JSON.stringify(value)).length <= credentialFieldBytes
  )
}
const username = name.refine(fitsInput)
const password = z.string().min(1).refine(fitsInput)
export const passwordChange = z.strictObject({
  currentPassword: z.string().min(1),
  newPassword: password,
})

export const newUser = z.strictObject({ username, password })
export const userChange = z.union([
  z.strictObject({ username }),
  z.strictObject({ active: z.boolean() }),
])
export const passwordReset = z.strictObject({ password })
export const groupName = z.strictObject({ name })

export const adminUsers = z.array(
  z.object({ id: z.string(), username: z.string(), active: z.boolean() }),
)
export const adminGroups = z.object({
  groups: z.array(z.object({ id: z.string(), name: z.string() })),
  memberships: z.array(z.object({ userId: z.string(), groupId: z.string() })),
})
export type AdminUser = z.infer<typeof adminUsers>[number]
export type AdminGroup = z.infer<typeof adminGroups>['groups'][number]
export type Directory = z.infer<typeof adminGroups> & { users: AdminUser[] }

export const documentChange = z.strictObject({ state: z.enum(['pending_review', 'active']) })

export const adminDocuments = z.array(
  documentChange.extend({
    id: z.uuid(),
    name: z.string(),
    registeredAt: z.number(),
    registeredBy: z.string(),
  }),
)
export type AdminDocument = z.infer<typeof adminDocuments>[number]
export const uploadedDocument = z.object({ id: z.uuid(), cleanupPending: z.boolean().optional() })

// Validate the review fields the shell displays. SQL is authored text only.
const reportColumn = z.object({
  name: z.string(),
  declaredType: z.string(),
  affinity: z.string(),
  nullable: z.boolean(),
})
const definition = z.object({ name: z.string(), sql: z.string().nullable() })
export const inspectionReport = z.object({
  sources: z
    .array(
      definition.extend({
        kind: z.enum(['table', 'view']),
        strict: z.boolean(),
        compatibility: z.enum(['potentially_editable', 'requires_mapping', 'read_only']),
        primaryKey: z.array(z.string()),
        columns: z.array(reportColumn).min(1),
        indexes: z.array(definition),
        triggers: z.array(definition),
        foreignKeys: z.array(
          z.object({
            id: z.number(),
            table: z.string(),
            onDelete: z.string(),
            onUpdate: z.string(),
            columns: z.array(z.object({ from: z.string(), to: z.string().nullable() })),
          }),
        ),
        diagnostics: z.array(
          z.object({
            code: z.enum([
              'view',
              'missing_primary_key',
              'nullable_primary_key',
              'unsupported_identity',
              'untyped_column',
              'strict_any',
              'hidden_column',
              'generated_column',
              'trigger_review',
              'ambiguous_relationship',
              'referential_action_review',
            ]),
            column: z.string().optional(),
            trigger: z.string().optional(),
            foreignKey: z.number().optional(),
          }),
        ),
      }),
    )
    .min(1),
})
export type InspectionReport = z.infer<typeof inspectionReport>

export const documentGrants = z.array(
  z.union([
    z.object({ userId: z.string(), groupId: z.null() }),
    z.object({ userId: z.null(), groupId: z.string() }),
  ]),
)

// Unconditional page rules only. Preserve stable IDs exactly.
const ruleId = z.string().refine((id) => id.trim().length > 0 && !id.includes('\0'))
export const pageViewRules = z.array(
  z.strictObject({
    subject: z.union([
      z.strictObject({ type: z.literal('authenticated') }),
      z.strictObject({ type: z.enum(['user', 'group']), id: ruleId }),
    ]),
    resource: z.strictObject({ type: z.literal('page'), id: ruleId }),
    operation: z.literal('view'),
    effect: z.enum(['allow', 'deny']),
  }),
)
