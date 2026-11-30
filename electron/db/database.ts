import fs from 'fs';
import path from 'path';
import initSqlJs from 'sql.js';
import type { Database as SqlJsDatabase, SqlJsStatic, SqlValue } from 'sql.js';
import { tr } from '../translate';

export type SqlParam = string | number | null;

/**
 * SQLite database held in memory (sql.js / WebAssembly) and written to a single file
 * on disk after every committed change. No native modules are needed, so the same
 * build works on 32-bit and 64-bit Windows 7, 8, 10 and 11.
 */
export class AppDatabase {
  private db: SqlJsDatabase;
  private txDepth = 0;

  constructor(
    SQL: SqlJsStatic,
    data: Uint8Array | null,
    readonly filePath: string | null,
  ) {
    this.db = data ? new SQL.Database(data) : new SQL.Database();
    this.configure();
  }

  /** Connection settings. Re-applied after export(), which may reopen the connection. */
  private configure(): void {
    this.db.exec('PRAGMA foreign_keys = ON;');
    // Unicode-aware lower() so searching works for every language (SQLite's LIKE only folds ASCII).
    this.db.create_function('ulower', (value: SqlValue) => (typeof value === 'string' ? value.toLowerCase() : value));
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  all<T>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      if (params.length) stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as unknown as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  get<T>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    try {
      if (params.length) stmt.bind(params);
      return stmt.step() ? (stmt.getAsObject() as unknown as T) : undefined;
    } finally {
      stmt.free();
    }
  }

  /** First column of the first row (or null). */
  value<T extends SqlValue = number>(sql: string, params: SqlParam[] = []): T | null {
    const stmt = this.db.prepare(sql);
    try {
      if (params.length) stmt.bind(params);
      return stmt.step() ? (stmt.get()[0] as T) : null;
    } finally {
      stmt.free();
    }
  }

  run(sql: string, params: SqlParam[] = []): { changes: number; lastInsertId: number } {
    const stmt = this.db.prepare(sql);
    try {
      stmt.run(params.length ? params : undefined);
    } finally {
      stmt.free();
    }
    const changes = this.db.getRowsModified();
    const lastInsertId = Number(this.value('SELECT last_insert_rowid()'));
    return { changes, lastInsertId };
  }

  get inTransaction(): boolean {
    return this.txDepth > 0;
  }

  /**
   * Runs fn inside a transaction and saves the file when the outermost transaction commits.
   * Nested calls simply join the outer transaction.
   */
  transaction<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.db.exec('BEGIN');
    this.txDepth = 1;
    let result: T;
    try {
      result = fn();
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* the transaction may already be closed */
      }
      throw err;
    } finally {
      this.txDepth = 0;
    }
    this.persist();
    return result;
  }

  /** Full binary image of the database (a normal SQLite file). */
  export(): Uint8Array {
    const data = this.db.export();
    this.configure();
    return data;
  }

  /** Writes the database file to disk (atomically). */
  persist(): void {
    if (!this.filePath) return;
    writeFileAtomic(this.filePath, this.export());
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------- loading

let sqlPromise: Promise<SqlJsStatic> | null = null;

export function loadSqlJs(wasmPath: string): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    const bytes = fs.readFileSync(wasmPath);
    const wasmBinary = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    sqlPromise = initSqlJs({ wasmBinary });
  }
  return sqlPromise;
}

export class DatabaseFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseFileError';
  }
}

/** Checks that bytes are a healthy SQLite database. Throws DatabaseFileError otherwise. */
export function verifyDatabaseBytes(SQL: SqlJsStatic, data: Uint8Array): void {
  let db: SqlJsDatabase | null = null;
  try {
    db = new SQL.Database(data);
    const res = db.exec('PRAGMA quick_check');
    const status = res[0]?.values?.[0]?.[0];
    if (status !== 'ok') throw new DatabaseFileError(tr('The data file is damaged ({detail}).', { detail: String(status) }));
  } catch (err) {
    if (err instanceof DatabaseFileError) throw err;
    throw new DatabaseFileError(tr('The file is not a valid Item-Management data file ({detail}).', { detail: (err as Error).message }));
  } finally {
    db?.close();
  }
}

export function openDatabaseFile(SQL: SqlJsStatic, filePath: string): AppDatabase {
  if (!fs.existsSync(filePath)) {
    const db = new AppDatabase(SQL, null, filePath);
    db.persist();
    return db;
  }
  const data = fs.readFileSync(filePath);
  verifyDatabaseBytes(SQL, data);
  return new AppDatabase(SQL, data, filePath);
}

export function openMemoryDatabase(SQL: SqlJsStatic): AppDatabase {
  return new AppDatabase(SQL, null, null);
}

// ---------------------------------------------------------------- safe file writing

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Writes to "<file>.tmp", flushes it to the disk and then renames it over the real file,
 * so a power cut can never leave a half-written database. Retries when antivirus or
 * backup software briefly locks the file (common on Windows).
 */
export function writeFileAtomic(filePath: string, data: Uint8Array): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    let offset = 0;
    while (offset < data.length) offset += fs.writeSync(fd, data, offset, data.length - offset);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      lastError = err;
      sleepSync(60 * (attempt + 1));
    }
  }
  // Last resort: copy over the file instead of renaming.
  try {
    fs.copyFileSync(tmp, filePath);
    fs.unlinkSync(tmp);
  } catch {
    throw lastError instanceof Error ? lastError : new Error(tr('Could not save the data file.'));
  }
}
