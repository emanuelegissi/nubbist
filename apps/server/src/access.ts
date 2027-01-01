type Subject = { type: 'authenticated' } | { type: 'user' | 'group'; id: string }
type Target = {
  documentId: string
  resource:
    | { type: 'page' | 'widget' | 'action' | 'entity'; id: string }
    | { type: 'field'; entityId: string; id: string }
  operation: string
}
type Rule = Target & {
  subject: Subject
  effect: 'allow' | 'deny'
  // Only IDs retained by compareSchema for this grant and operation.
  approvedFieldIds?: readonly string[]
  condition?: () => boolean | null
}

function matchesResource(rule: Rule, target: Target['resource']) {
  const resource = rule.resource
  if (target.type !== 'field') return resource.type === target.type && resource.id === target.id
  if (resource.type === 'field')
    return resource.entityId === target.entityId && resource.id === target.id
  if (resource.type !== 'entity' || resource.id !== target.entityId) return false
  // Entity denials cover every field. Approvals belong to one grant.
  return (
    rule.effect === 'deny' ||
    (Array.isArray(rule.approvedFieldIds) && rule.approvedFieldIds.includes(target.id))
  )
}

// Synthetic only. The caller supplies one admitted principal, complete group
// membership and conditions bound to the current evaluation context.
export function allows(
  userId: string,
  groups: ReadonlySet<string>,
  target: Target,
  rules: readonly Rule[],
): boolean {
  if (!userId || !target.documentId || !target.resource.id || !target.operation) return false
  const targetResource = target.resource
  if (targetResource.type === 'field' && !targetResource.entityId) return false
  let granted = false
  for (const rule of rules) {
    if (rule.documentId !== target.documentId || rule.operation !== target.operation) continue
    if (!matchesResource(rule, targetResource)) continue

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
