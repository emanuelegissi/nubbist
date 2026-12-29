import { z } from 'zod'

const name = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0'))
const password = z.string().min(1)

export const newUser = z.strictObject({ username: name, password })
export const userChange = z.union([
  z.strictObject({ username: name }),
  z.strictObject({ active: z.boolean() }),
])
export const passwordReset = z.strictObject({ password })
export const groupName = z.strictObject({ name })
