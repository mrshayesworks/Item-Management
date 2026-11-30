import fs from 'fs';
import path from 'path';

let logFile: string | null = null;
const MAX_SIZE = 2 * 1024 * 1024;

export function initLogger(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    logFile = path.join(dir, 'app.log');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_SIZE) {
      fs.renameSync(logFile, path.join(dir, 'app.old.log'));
    }
  } catch {
    logFile = null;
  }
}

function write(level: string, message: string, err?: unknown): void {
  const detail = err instanceof Error ? ` ${err.stack ?? err.message}` : err !== undefined ? ` ${String(err)}` : '';
  const line = `${new Date().toISOString()} [${level}] ${message}${detail}\n`;
  if (level === 'ERROR') console.error(line.trim());
  else console.log(line.trim());
  if (!logFile) return;
  try {
    fs.appendFileSync(logFile, line);
  } catch {
    /* ignore */
  }
}

export const log = {
  info: (message: string) => write('INFO', message),
  warn: (message: string, err?: unknown) => write('WARN', message, err),
  error: (message: string, err?: unknown) => write('ERROR', message, err),
};
