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
