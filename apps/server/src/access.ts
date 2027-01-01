type Subject = { type: 'authenticated' } | { type: 'user' | 'group'; id: string }
type Target = {
  documentId: string
  resource: { type: 'page' | 'widget' | 'action' | 'entity' | 'field'; id: string }
  operation: string
}
type Rule = Target & {
  subject: Subject
  effect: 'allow' | 'deny'
  // Only IDs retained by compareSchema for this grant and operation.
  approvedFieldIds?: readonly string[]
  condition?: () => boolean | null
}

// Synthetic only. The caller supplies one admitted principal, complete group
// membership and conditions bound to the current evaluation context.
export function allows(
  userId: string,
  groups: ReadonlySet<string>,
  target: Target & { fieldId?: string },
  rules: readonly Rule[],
): boolean {
  if (!userId || !target.documentId || !target.resource.id || !target.operation) return false
  const { fieldId } = target
  if (fieldId !== undefined && (!fieldId || target.resource.type !== 'entity')) return false
  let granted = false
  for (const rule of rules) {
    if (
      rule.documentId !== target.documentId ||
      rule.resource.type !== target.resource.type ||
      rule.resource.id !== target.resource.id ||
      rule.operation !== target.operation
    )
      continue

    // Entity denials cover every field. Never pool approvals across grants.
    if (
      fieldId !== undefined &&
      rule.effect === 'allow' &&
      (!Array.isArray(rule.approvedFieldIds) || !rule.approvedFieldIds.includes(fieldId))
    )
      continue

    const { subject, effect, condition } = rule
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
