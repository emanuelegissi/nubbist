type Subject = { type: 'authenticated' } | { type: 'user' | 'group'; id: string }
type Rule = {
  subject: Subject
  effect: 'allow' | 'deny'
  condition?: () => boolean | null
}

// Synthetic only. The caller supplies one admitted principal, complete group
// membership and rules scoped to one document, resource, operation and row.
export function allows(
  userId: string,
  groups: ReadonlySet<string>,
  rules: readonly Rule[],
): boolean {
  if (!userId) return false
  let granted = false
  for (const { subject, effect, condition } of rules) {
    switch (subject.type) {
      case 'user':
        if (subject.id !== userId) continue
        break
      case 'group':
        if (!groups.has(subject.id)) continue
        break
      case 'authenticated':
        break
      default:
        return false
    }

    let match: boolean | null
    try {
      match = condition === undefined ? true : condition()
    } catch {
      return false
    }
    if (match !== true && match !== false && match !== null) return false
    if (effect === 'deny') {
      if (match !== false) return false
    } else if (effect === 'allow') {
      if (match === true) granted = true
    } else return false
  }
  return granted
}
