import { openDatabase } from './sqlite.ts'

// Append only. The first entry upgrades an empty home to version 1.
export const migrations: readonly string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY CHECK (length(trim(id)) > 0),
    username TEXT NOT NULL UNIQUE CHECK (length(trim(username)) > 0),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    language TEXT,
    locale TEXT
  ) STRICT;

  CREATE TABLE groups (
    id TEXT PRIMARY KEY CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0)
  ) STRICT;

  CREATE TABLE memberships (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    PRIMARY KEY (group_id, user_id)
  ) STRICT;
  CREATE INDEX memberships_by_user ON memberships(user_id);

  CREATE TABLE instance_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    language TEXT NOT NULL,
    locale TEXT NOT NULL
  ) STRICT;
  INSERT INTO instance_settings VALUES (1, 'en', 'en-US');
  INSERT INTO groups VALUES ('owner', 'owner');

  CREATE TRIGGER stable_user_id BEFORE UPDATE OF id ON users
  WHEN NEW.id <> OLD.id
  BEGIN
    SELECT RAISE(ABORT, 'User ID is immutable');
  END;

  CREATE TRIGGER stable_group_id BEFORE UPDATE OF id ON groups
  WHEN NEW.id <> OLD.id
  BEGIN
    SELECT RAISE(ABORT, 'Group ID is immutable');
  END;

  CREATE TRIGGER protect_owner_name BEFORE UPDATE OF name ON groups
  WHEN OLD.id = 'owner' AND NEW.name <> OLD.name
  BEGIN
    SELECT RAISE(ABORT, 'Cannot rename the owner group');
  END;

  CREATE TRIGGER protect_owner BEFORE DELETE ON groups
  WHEN OLD.id = 'owner'
  BEGIN
    SELECT RAISE(ABORT, 'Cannot delete the owner group');
  END;

  -- Bootstrap starts empty. Guard transitions that remove an active owner.
  CREATE VIEW active_owners AS
    SELECT user_id FROM memberships JOIN users ON users.id = user_id
    WHERE group_id = 'owner' AND active = 1;

  CREATE TRIGGER keep_owner_on_delete AFTER DELETE ON memberships
  WHEN OLD.group_id = 'owner' AND (SELECT active FROM users WHERE id = OLD.user_id) = 1
    AND NOT EXISTS (SELECT 1 FROM active_owners)
  BEGIN
    SELECT RAISE(ABORT, 'Cannot remove the last active owner');
  END;

  CREATE TRIGGER keep_owner_on_update AFTER UPDATE ON memberships
  WHEN OLD.group_id = 'owner' AND (SELECT active FROM users WHERE id = OLD.user_id) = 1
    AND NOT EXISTS (SELECT 1 FROM active_owners)
  BEGIN
    SELECT RAISE(ABORT, 'Cannot remove the last active owner');
  END;

  CREATE TRIGGER keep_owner_on_deactivation BEFORE UPDATE OF active ON users
  WHEN NEW.active = 0 AND OLD.id IN (SELECT user_id FROM active_owners)
    AND (SELECT count(*) FROM active_owners) = 1
  BEGIN
    SELECT RAISE(ABORT, 'Cannot deactivate the last active owner');
  END;
  `,
  `
  CREATE TABLE local_credentials (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    algorithm TEXT NOT NULL,
    version INTEGER NOT NULL,
    n INTEGER NOT NULL,
    r INTEGER NOT NULL,
    p INTEGER NOT NULL,
    salt BLOB NOT NULL,
    derived_key BLOB NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE sessions (
    token_digest BLOB PRIMARY KEY CHECK (length(token_digest) = 32),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_by_user ON sessions(user_id);
  CREATE INDEX sessions_by_expiry ON sessions(expires_at);

  CREATE TRIGGER revoke_on_deactivation AFTER UPDATE OF active ON users
  WHEN NEW.active = 0
  BEGIN
    DELETE FROM sessions WHERE user_id = OLD.id;
  END;

  CREATE TRIGGER revoke_on_password_change AFTER UPDATE ON local_credentials
  BEGIN
    DELETE FROM sessions WHERE user_id = OLD.user_id;
  END;

  CREATE TRIGGER revoke_on_credential_removal AFTER DELETE ON local_credentials
  BEGIN
    DELETE FROM sessions WHERE user_id = OLD.user_id;
  END;
  `,
  `
  -- Keep stable target IDs even after an empty group is deleted.
  CREATE TABLE admin_audit (
    id INTEGER PRIMARY KEY,
    actor_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    target_id TEXT NOT NULL,
    member_id TEXT REFERENCES users(id),
    created_at INTEGER NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE documents (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    registered_at INTEGER NOT NULL,
    registered_by TEXT NOT NULL REFERENCES users(id),
    state TEXT NOT NULL DEFAULT 'pending_review' CHECK (state = 'pending_review')
  ) STRICT;

  CREATE TRIGGER stable_document_id BEFORE UPDATE OF id ON documents
  WHEN NEW.id <> OLD.id
  BEGIN
    SELECT RAISE(ABORT, 'Document ID is immutable');
  END;
  `,
  `
  ALTER TABLE documents ADD COLUMN inspection_json TEXT
    CHECK (inspection_json IS NULL OR json_valid(inspection_json));
  `,
  `
  -- Rebuild to widen the v5 state constraint. Keep every v6 report verbatim.
  CREATE TABLE documents_v7 (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    registered_at INTEGER NOT NULL,
    registered_by TEXT NOT NULL REFERENCES users(id),
    state TEXT NOT NULL DEFAULT 'pending_review' CHECK (state IN ('pending_review','active')),
    inspection_json TEXT CHECK (inspection_json IS NULL OR json_valid(inspection_json)),
    CHECK (state <> 'active' OR inspection_json IS NOT NULL)
  ) STRICT;
  INSERT INTO documents_v7 SELECT id, name, registered_at, registered_by, state, inspection_json FROM documents;
  DROP TABLE documents;
  ALTER TABLE documents_v7 RENAME TO documents;
  CREATE TRIGGER stable_document_id BEFORE UPDATE OF id ON documents
  WHEN NEW.id <> OLD.id
  BEGIN
    SELECT RAISE(ABORT, 'Document ID is immutable');
  END;

  CREATE TABLE document_grants (
    document_id TEXT NOT NULL REFERENCES documents(id),
    user_id TEXT REFERENCES users(id),
    group_id TEXT REFERENCES groups(id),
    CHECK ((user_id IS NULL) <> (group_id IS NULL)),
    UNIQUE (document_id, user_id),
    UNIQUE (document_id, group_id)
  ) STRICT;
  -- Like target_id, keep the historical group ID even after deletion.
  ALTER TABLE admin_audit ADD COLUMN subject_group_id TEXT;
  `,
]

export function migrateHome(db: ReturnType<typeof openDatabase>, steps: readonly string[]) {
  db.transaction(() => {
    const version = db.get('PRAGMA user_version')?.user_version
    if (typeof version !== 'bigint' || version < 0n || version > steps.length) {
      throw new Error(`Unsupported home.sqlite schema version ${version} (latest ${steps.length})`)
    }
    for (let index = Number(version); index < steps.length; index++) {
      db.exec(steps[index])
      db.exec(`PRAGMA user_version = ${index + 1}`)
    }
  })
}

export function openHome(path: string) {
  const db = openDatabase(path)
  try {
    // Fire delete guards even for SQLite's INSERT OR REPLACE.
    db.exec('PRAGMA recursive_triggers = ON')
    migrateHome(db, migrations)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
