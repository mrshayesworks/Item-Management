import path from 'path';
import { expect } from 'vitest';
import { loadSqlJs, openMemoryDatabase, type AppDatabase } from '../electron/db/database';
import { migrate } from '../electron/db/migrations';
import { AppError } from '../electron/services/common';

export const WASM = path.resolve(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm');

export async function newDb(): Promise<AppDatabase> {
  const SQL = await loadSqlJs(WASM);
  const db = openMemoryDatabase(SQL);
  migrate(db);
  return db;
}

/** Runs fn and checks that it throws an AppError with the given code. Returns the error. */
export function expectAppError(fn: () => unknown, code: AppError['code']): AppError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(code);
    return err as AppError;
  }
  throw new Error(`Expected an AppError with code ${code}, but nothing was thrown`);
}

export const cents = (value: number) => Math.round(value * 100);
