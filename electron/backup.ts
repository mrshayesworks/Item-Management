import fs from 'fs';
import path from 'path';
import { todayLocal } from '../shared/dates';
import type { BackupInfo } from '../shared/types';
import { writeFileAtomic, type AppDatabase } from './db/database';

const KEEP_AUTO = 30;
const KEEP_SAFETY = 10;

function stamp(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${todayLocal(now)}_${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
}

function kindOf(name: string): BackupInfo['kind'] {
  if (name.startsWith('auto-')) return 'auto';
  if (name.startsWith('safety-')) return 'safety';
  return 'manual';
}

/** Copies of the data file kept in the "backups" folder next to the data. */
export class BackupManager {
  constructor(readonly dir: string) {}

  list(): BackupInfo[] {
    if (!fs.existsSync(this.dir)) return [];
    return fs
      .readdirSync(this.dir)
      .filter((name) => name.endsWith('.db'))
      .map((name) => {
        const full = path.join(this.dir, name);
        const st = fs.statSync(full);
        return { name, path: full, size: st.size, createdAt: st.mtime.toISOString(), kind: kindOf(name) };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  create(db: AppDatabase, kind: 'manual' | 'safety' = 'manual'): BackupInfo {
    const name = `${kind}-${stamp()}.db`;
    const full = path.join(this.dir, name);
    writeFileAtomic(full, db.export());
    if (kind === 'safety') this.prune('safety', KEEP_SAFETY);
    const st = fs.statSync(full);
    return { name, path: full, size: st.size, createdAt: st.mtime.toISOString(), kind };
  }

  /** One automatic backup per day (made when the app starts). Keeps the last 30. */
  autoDaily(db: AppDatabase): void {
    const name = `auto-${todayLocal()}.db`;
    const full = path.join(this.dir, name);
    if (!fs.existsSync(full)) writeFileAtomic(full, db.export());
    this.prune('auto', KEEP_AUTO);
  }

  latestAuto(): BackupInfo | null {
    return this.list().find((b) => b.kind === 'auto') ?? null;
  }

  private prune(kind: BackupInfo['kind'], keep: number): void {
    const old = this.list()
      .filter((b) => b.kind === kind)
      .slice(keep);
    for (const b of old) {
      try {
        fs.unlinkSync(b.path);
      } catch {
        /* ignore */
      }
    }
  }
}
