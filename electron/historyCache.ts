import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Connection, Dict } from '../src/types'

type Storage = Pick<
  typeof import('electron').safeStorage,
  'isEncryptionAvailable' | 'encryptString' | 'decryptString'
>
const mb = 1024 * 1024
const key = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')

// Untrusted, disposable previews. Never persist RPC bodies, tool arguments,
// approvals, draft text, inline images or a user's server/identity in plaintext.
export class HistoryCache {
  private db?: DatabaseSync
  private limit = 32
  private path: string
  private storage: Storage
  constructor(path: string, storage: Storage) {
    this.path = path
    this.storage = storage
  }
  close() {
    this.db?.close()
    this.db = undefined
  }
  private open() {
    if (this.db) return this.db
    // Don't block app startup on DB initialization or unavailable native bindings.
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
    const db = new DatabaseSync(this.path)
    try {
      db.exec(`PRAGMA auto_vacuum=FULL;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS previews(id TEXT PRIMARY KEY, owner TEXT NOT NULL, touched INTEGER NOT NULL, body BLOB NOT NULL);
        CREATE INDEX IF NOT EXISTS recent ON previews(touched);
        CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY, cap INTEGER NOT NULL);`)
      this.limit = Number(db.prepare('SELECT cap FROM prefs WHERE id=1').get()?.cap ?? 32)
      this.db = db
      this.trim()
      return db
    } catch (err) {
      db.close()
      this.db = undefined
      throw err
    }
  }
  private trim() {
    const db = this.db!
    db.prepare('DELETE FROM previews WHERE touched < ?').run(Date.now() - 7 * 86400000)
    db.prepare(
      `DELETE FROM previews WHERE id IN (
      SELECT id FROM (SELECT id, SUM(length(body)) OVER (ORDER BY touched DESC, rowid DESC) AS size FROM previews)
      WHERE size > ?
    )`,
    ).run(this.limit * mb)
  }
  handle(state: Connection, op: string, data: Dict = {}): Dict {
    if (state.status !== 'online' || !state.username || !state.url) return {}
    try {
      const db = this.open()
      if (op === 'clear' || op === 'limit' || op === 'status') {
        if (op === 'clear') db.exec('DELETE FROM previews')
        if (op === 'limit' && [0, 8, 32, 64, 128].includes(data.limit)) {
          db.prepare('INSERT OR REPLACE INTO prefs VALUES(1,?)').run(data.limit)
          this.limit = data.limit
          this.trim()
        }
        return {
          limit: this.limit,
          bytes: db.prepare('SELECT SUM(length(body)) AS n FROM previews').get()?.n ?? 0,
          enabled: !!state.saved && this.storage.isEncryptionAvailable(),
        }
      }
      if (!data || typeof data.profile !== 'string' || !data.profile || typeof data.install !== 'string')
        return {}
      const owner = key(state.url, state.username, data.install, data.profile)
      if (op === 'forget') {
        db.prepare('DELETE FROM previews WHERE owner=?').run(owner)
        return {}
      }
      if (
        !state.saved ||
        !this.limit ||
        !this.storage.isEncryptionAvailable() ||
        typeof data.sid !== 'string' ||
        !data.sid
      )
        return {}
      const id = key(owner, data.sid)
      if (op === 'read') {
        const row = db
          .prepare('SELECT body FROM previews WHERE id=? AND touched>=?')
          .get(id, Date.now() - 7 * 86400000)
        if (row?.body instanceof Uint8Array) {
          const decoded = JSON.parse(this.storage.decryptString(Buffer.from(row.body)))
          if (decoded.id === id && Array.isArray(decoded.lines)) return { lines: decoded.lines }
        }
      }
      if (op === 'write' && Array.isArray(data.lines)) {
        let size = 0
        const lines = []
        for (const item of data.lines.slice(-50).reverse()) {
          if (
            !item ||
            !['bot', 'user'].includes(item.side) ||
            typeof item.id !== 'string' ||
            typeof item.text !== 'string' ||
            !item.text
          )
            continue
          if (
            item.text.length > 64000 ||
            item.id.length > 256 ||
            item.live ||
            item.delivery ||
            item.mail ||
            item.files?.length ||
            /data:[^,]{0,100};base64,/i.test(item.text)
          )
            continue
          size += Buffer.byteLength(item.text)
          if (size > 256 * 1024) break
          lines.push({
            id: item.id,
            text: item.text,
            side: item.side,
            time: Number.isFinite(item.time) ? item.time : undefined,
            name: typeof item.name === 'string' ? item.name.slice(0, 128) : undefined,
            visual: item.visual === true,
          })
        }
        if (!lines.length) db.prepare('DELETE FROM previews WHERE id=?').run(id)
        else {
          const body = this.storage.encryptString(JSON.stringify({ id, lines: lines.reverse() }))
          db.prepare('INSERT OR REPLACE INTO previews VALUES(?,?,?,?)').run(id, owner, Date.now(), body)
          this.trim()
        }
      }
      return {}
    } catch {
      return { unavailable: true }
    }
  }
}
