import { type Home, resolveUser } from './sessions.ts'

export class AdminError extends Error {
  readonly status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

export function isOwner(db: Home, id: string) {
  return !!db.get('SELECT 1 FROM active_owners WHERE user_id = ?', id)
}

export function administration(db: Home, token: string | undefined, expected?: string | string[]) {
  function owner() {
    const user = token && resolveUser(db, token)
    if (!user) throw new AdminError(401, 'authentication_failed')
    if (!isOwner(db, String(user.id))) {
      throw new AdminError(403, 'owner_required')
    }
    if (expected !== undefined && expected !== encodeURIComponent(String(user.id))) {
      throw new AdminError(409, 'account_changed')
    }
    return String(user.id)
  }

  function write(
    action: string,
    target: string,
    change: (actor: string, now: number) => false | undefined,
    member?: string,
    subjectGroup?: string,
  ) {
    db.transaction(() => {
      // Password derivation can take time. Recheck the live session and membership at commit.
      const actor = owner()
      const now = Date.now()
      if (change(actor, now) === false) return
      db.run(
        `INSERT INTO admin_audit (actor_id, action, target_id, member_id, subject_group_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        actor,
        action,
        target,
        member ?? null,
        subjectGroup ?? null,
        now,
      )
    })
  }

  return { owner, write }
}
