import type { BuildReceipt } from './managed-build'
import { randomUUID } from 'node:crypto'
import DatabaseSync from '../../sqlite/sync-database'
import { hardenSqliteDatabaseFiles } from '../../sqlite/harden-database-files'
import { join } from 'node:path'
import { managedSessionPrefix } from '../../../shared/bots/managed-session-identity'
import { digest, type Binding, type ManagedSend } from './managed-binding-store'

export class ManagedBindingDatabase {
  private db: DatabaseSync
  constructor(path: string) {
    const filename = join(path, 'managed-bot-bindings.sqlite')
    this.db = new DatabaseSync(filename)
    hardenSqliteDatabaseFiles(filename)
    this.db.exec(`
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS binding(
        binding_id TEXT PRIMARY KEY,session_id TEXT NOT NULL UNIQUE,
        fingerprint TEXT NOT NULL,body TEXT NOT NULL,ready INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS missing_history(
        session_id TEXT PRIMARY KEY REFERENCES binding(session_id), detected_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS operation(
        operation_id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES binding(session_id),
        body TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS operation_by_session ON operation(session_id);
      CREATE INDEX IF NOT EXISTS operation_by_provider ON operation(json_extract(body,'$.providerSessionId'));
      CREATE TABLE IF NOT EXISTS build_receipts(
        operation_id TEXT NOT NULL REFERENCES operation(operation_id),call_id TEXT NOT NULL,
        body TEXT NOT NULL,PRIMARY KEY(operation_id,call_id)
      );
      CREATE TABLE IF NOT EXISTS managed_read(
        operation_id TEXT NOT NULL REFERENCES operation(operation_id),call_id TEXT NOT NULL,
        digest TEXT NOT NULL,PRIMARY KEY(operation_id,call_id)
      );
    `)
  }
  beginBuild(operation: string, receipt: BuildReceipt) {
    const created = this.db
      .prepare('INSERT OR IGNORE INTO build_receipts VALUES(?,?,?)')
      .run(operation, receipt.callId, JSON.stringify(receipt))
    return created.changes === 1
  }
  finishBuild(operation: string, receipt: BuildReceipt) {
    this.db
      .prepare(
        "UPDATE build_receipts SET body=? WHERE operation_id=? AND call_id=? AND json_extract(body,'$.state')='started'"
      )
      .run(JSON.stringify(receipt), operation, receipt.callId)
  }
  builds(operation: string): BuildReceipt[] {
    return this.db
      .prepare('SELECT body FROM build_receipts WHERE operation_id=? ORDER BY rowid')
      .all(operation)
      .map((row) => JSON.parse(String(row.body)))
  }
  shrinkMemory() {
    this.db.exec('PRAGMA shrink_memory')
  }
  close(): void {
    this.db.close()
  }
  reserve(input: Omit<Binding, 'sessionId'>): { binding: Binding; fresh: boolean; ready: boolean } {
    const key = digest(input)
    const binding = { ...input, sessionId: managedSessionPrefix + randomUUID() }
    const result = this.db
      .prepare(
        'INSERT OR IGNORE INTO binding(binding_id,session_id,fingerprint,body) VALUES(?,?,?,?)'
      )
      .run(input.bindingId, binding.sessionId, key, JSON.stringify(binding))
    const row = this.db.prepare('SELECT * FROM binding WHERE binding_id=?').get(input.bindingId)
    if (!row || row.fingerprint !== key) {
      throw new Error('BINDING_CONFLICT')
    }
    return {
      binding: JSON.parse(String(row.body)),
      fresh: result.changes === 1,
      ready: row.ready === 1
    }
  }
  confirm(id: string): Binding {
    this.db.prepare('UPDATE binding SET ready=1 WHERE session_id=?').run(id)
    return this.lookup(id)
  }
  lookup(id: string): Binding {
    const row = this.db.prepare('SELECT body FROM binding WHERE session_id=? AND ready=1').get(id)
    if (!row) {
      throw new Error('BINDING_UNKNOWN')
    }
    return JSON.parse(String(row.body))
  }
  recordRead(id: string, call: string, fingerprint: string) {
    this.db.prepare('INSERT OR IGNORE INTO managed_read VALUES(?,?,?)').run(id, call, fingerprint)
    const prior = this.db
      .prepare('SELECT digest FROM managed_read WHERE operation_id=? AND call_id=?')
      .get(id, call)
    if (prior?.digest !== fingerprint) {
      throw new Error('READ_CHANGED')
    }
  }
  snapshot() {
    return {
      bindings: this.db
        .prepare('SELECT body FROM binding WHERE ready=1')
        .all()
        .map((row): Binding => JSON.parse(String(row.body))),
      missing: this.db
        .prepare('SELECT session_id FROM missing_history')
        .all()
        .map((row) => String(row.session_id)),
      providers: this.db
        .prepare(
          "SELECT DISTINCT json_extract(body,'$.providerSessionId') AS id FROM operation WHERE json_extract(body,'$.providerSessionId') IS NOT NULL"
        )
        .all()
        .map((row) => String(row.id))
    }
  }
  canContinue(sessionId: string) {
    return !this.db.prepare('SELECT 1 FROM missing_history WHERE session_id=?').get(sessionId)
  }
  // A failure to reopen cannot invalidate an earlier real handover. Only
  // registrations that never reached admission can be proven unexecuted here.
  missingHistory(sessionId: string): void {
    this.lookup(sessionId)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare('INSERT OR IGNORE INTO missing_history VALUES(?,?)')
        .run(sessionId, Date.now())
      this.db
        .prepare(
          "UPDATE operation SET body=json_set(body,'$.state','denied','$.reason','NEW_SESSION_REQUIRED') WHERE session_id=? AND json_extract(body,'$.state')='registered'"
        )
        .run(sessionId)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  operation(id: string): ManagedSend | undefined {
    const row = this.db.prepare('SELECT body FROM operation WHERE operation_id=?').get(id)
    return row ? JSON.parse(String(row.body)) : undefined
  }
  record(input: ManagedSend): boolean {
    if (!this.canContinue(input.sessionId) && !this.operation(input.operationId)) {
      throw new Error('NEW_SESSION_REQUIRED')
    }
    const change = this.db
      .prepare('INSERT OR IGNORE INTO operation VALUES(?,?,?)')
      .run(input.operationId, input.sessionId, JSON.stringify(input))
    if (change.changes === 1) {
      return true
    }
    const old = this.operation(input.operationId)
    if (
      !old ||
      old.sessionId !== input.sessionId ||
      old.source !== input.source ||
      old.fingerprint !== input.fingerprint
    ) {
      throw new Error('OPERATION_CONFLICT')
    }
    return false
  }
  advance(
    row: ManagedSend,
    state: ManagedSend['state'],
    extra: Partial<
      Pick<
        ManagedSend,
        | 'bodyHash'
        | 'messageId'
        | 'providerSessionId'
        | 'fence'
        | 'reason'
        | 'admittedOptions'
        | 'authorization'
      >
    > = {}
  ): void {
    if ((state === 'admitting' || state === 'authorized') && !this.canContinue(row.sessionId)) {
      throw new Error('NEW_SESSION_REQUIRED')
    }
    const update = this.db
      .prepare('UPDATE operation SET body=? WHERE operation_id=? AND body=?')
      .run(JSON.stringify({ ...row, ...extra, state }), row.operationId, JSON.stringify(row))
    if (update.changes !== 1) {
      throw new Error('OPERATION_UNCERTAIN')
    }
  }
}

const operations = [
  'snapshot',
  'reserve',
  'confirm',
  'operation',
  'record',
  'advance',
  'missingHistory',
  'beginBuild',
  'finishBuild',
  'builds',
  'recordRead'
] as const satisfies readonly (keyof ManagedBindingDatabase)[]
export type BindingOperation = (typeof operations)[number]

export function openBindings(path: string) {
  const db = new ManagedBindingDatabase(path)
  return {
    call(op: string, args: readonly unknown[]) {
      const method = operations.find((name) => name === op)
      if (!method) {
        return { found: false }
      }
      return { found: true, value: Reflect.apply(db[method], db, args) }
    },
    shrinkMemory: () => db.shrinkMemory(),
    dispose: () => db.close()
  }
}
