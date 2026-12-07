import { BrowserWindow, Menu, app, dialog, ipcMain, session, shell, type IpcMainInvokeEvent } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import type { ApiResponse } from '../shared/api';
import { formatDateTimeLocale, todayLocal } from '../shared/dates';
import type { AppInfo, CsvExportInput, I18nPayload } from '../shared/types';
import { BackupManager } from './backup';
import { AppDatabase, DatabaseFileError, loadSqlJs, openDatabaseFile, verifyDatabaseBytes, writeFileAtomic } from './db/database';
import { SCHEMA_VERSION, currentVersion, looksLikeAppDatabase, migrate } from './db/migrations';
import { FontStore } from './fonts';
import { createHandlers, isDatabaseEmpty, type Handlers } from './handlers';
import { LanguageManager } from './languages';
import { initLogger, log } from './logger';
import { AppError } from './services/common';
import { ensureDefaultUser, exportUsers, importUsers, resetPassword } from './services/auth';
import { seedDemoData } from './services/demo';
import { exportAppearance, importAppearance } from './services/settings';
import { runE2E } from './e2e';
import { runSmokeTest } from './smoke';
import { currentLocale, setTranslation, tr } from './translate';

type SqlJsStatic = Awaited<ReturnType<typeof loadSqlJs>>;

const isWindows = process.platform === 'win32';
const isWindows7 = isWindows && /^6\.1\./.test(os.release());

// Older graphics drivers on Windows 7 often show a blank window when GPU acceleration is on.
if (isWindows7 || process.env.ITEM_MGMT_NO_GPU === '1') app.disableHardwareAcceleration();
if (isWindows) app.setAppUserModelId('com.itemmanagement.desktop');

const customDataDir = process.env.ITEM_MGMT_DATA_DIR ? path.resolve(process.env.ITEM_MGMT_DATA_DIR) : null;
if (customDataDir) app.setPath('userData', path.join(customDataDir, 'chromium'));

const dataDir = customDataDir ?? path.join(app.getPath('userData'), 'data');
const dbPath = path.join(dataDir, 'item-management.db');
const backupsDir = path.join(dataDir, 'backups');
const configPath = path.join(dataDir, 'config.txt');
// Fonts the user added (Settings → Appearance).
const fonts = new FontStore(path.join(dataDir, 'fonts'));
const devUrl = process.env.ELECTRON_RENDERER_URL || null;
const indexHtml = path.join(__dirname, '../renderer/index.html');
const smokeDir = process.env.ITEM_MGMT_SMOKE_DIR || null;
// Developer self-checks: keep painting when the window is covered by other windows, so screenshots are current.
if (smokeDir) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
}

let SQL: SqlJsStatic;
let db: AppDatabase;
let backups: BackupManager;
let languages: LanguageManager;
let mainWindow: BrowserWindow | null = null;

// ---------------------------------------------------------------- languages

/** Folder with config.txt and the built-in language files (next to the program, or in the project). */
function findResourcesDir(): string {
  const candidates = [process.resourcesPath, path.dirname(app.getAppPath()), path.join(__dirname, '../../resources')];
  return candidates.find((d) => !!d && fs.existsSync(path.join(d, 'languages', 'en.txt'))) ?? path.join(__dirname, '../../resources');
}

function applyLanguage(): void {
  setTranslation(languages.translate(), languages.meta().locale);
}

function i18nPayload(): I18nPayload {
  return {
    language: languages.language,
    locale: languages.meta().locale,
    messages: languages.messages(),
    languages: languages.list(),
    folder: languages.folder,
    configPath,
    badFileNames: languages.badFileNames,
  };
}

// ---------------------------------------------------------------- database

function openAndMigrate(): AppDatabase {
  const opened = openDatabaseFile(SQL, dbPath);
  // An upgrade changes the data for good: keep a copy of it as it was (listed with the other backups).
  const version = currentVersion(opened);
  if (version > 0 && version < SCHEMA_VERSION) {
    try {
      const copy = backups.create(opened, 'safety');
      log.info(`Data upgrade from version ${version} to ${SCHEMA_VERSION}; the data before the upgrade is in ${copy.name}`);
    } catch (err) {
      log.warn('Could not keep a copy of the data before the upgrade', err);
    }
  }
  migrate(opened);
  return opened;
}

/** Opens the data file. If it is damaged, restores the newest automatic backup. */
function openDatabaseWithRecovery(): boolean {
  try {
    db = openAndMigrate();
    return true;
  } catch (err) {
    log.error('Could not open the data file', err);
    if (!(err instanceof DatabaseFileError)) {
      dialog.showErrorBox(tr('Item-Management cannot start'), `${(err as Error).message}\n\n${tr('Data file: {path}', { path: dbPath })}`);
      return false;
    }
    const latest = backups.list().find((b) => b.kind === 'auto') ?? backups.list()[0];
    if (!latest) {
      dialog.showErrorBox(
        tr('Item-Management cannot open your data'),
        `${tr('The data file is damaged and no backup was found.')}\n\n${(err as Error).message}\n\n${tr('Data file: {path}', { path: dbPath })}`,
      );
      return false;
    }
    const damaged = `${dbPath}.damaged-${Date.now()}`;
    try {
      fs.renameSync(dbPath, damaged);
      fs.copyFileSync(latest.path, dbPath);
      db = openAndMigrate();
    } catch (err2) {
      log.error('Restoring the backup failed', err2);
      dialog.showErrorBox(tr('Item-Management cannot open your data'), `${(err2 as Error).message}\n\n${tr('Data file: {path}', { path: dbPath })}`);
      return false;
    }
    dialog.showMessageBoxSync({
      type: 'warning',
      title: tr('Your data was restored from a backup'),
      message: tr('Your data file was damaged, so the latest automatic backup was restored.'),
      detail: `${tr('Backup from: {date}', { date: formatDateTimeLocale(latest.createdAt, currentLocale()) })}\n\n${tr('The damaged file was kept here:')}\n${damaged}`,
    });
    return true;
  }
}

/**
 * Forgotten password: "resetPassword = yes" in config.txt gives the user admin the password admin123 again.
 * The line is written back as "no" (it is also added to an older config.txt, so it is easy to find).
 */
function applyPasswordReset(): void {
  try {
    ensureDefaultUser(db);
    const config = languages.readConfig();
    const asked = (config.resetPassword ?? '').trim().toLowerCase() === 'yes';
    if (asked) {
      resetPassword(db);
      log.info('The password was reset to the default one (asked in config.txt)');
    }
    if (asked || config.resetPassword === undefined) languages.writeConfig({ ...config, resetPassword: 'no' });
  } catch (err) {
    log.error('The password could not be reset', err);
  }
}

function replaceDatabase(bytes: Uint8Array | null): void {
  // The login stays the one in use now: a backup or a new empty file has its own (older or default) password.
  // So does the look chosen on this computer (colors, font, text size), like the language.
  const users = exportUsers(db);
  const look = exportAppearance(db);
  const next = new AppDatabase(SQL, bytes, dbPath);
  migrate(next);
  importUsers(next, users);
  importAppearance(next, look);
  next.persist();
  const old = db;
  db = next;
  old.close();
}

async function restoreBackup(requestedPath?: string): Promise<{ restored: boolean }> {
  let file = requestedPath;
  if (file) {
    const resolved = path.resolve(file);
    if (!resolved.startsWith(path.resolve(backupsDir) + path.sep)) {
      throw new AppError('VALIDATION', tr('Please choose a backup from the list.'));
    }
    file = resolved;
  } else {
    const options: Electron.OpenDialogOptions = {
      title: tr('Choose a backup to restore'),
      defaultPath: backupsDir,
      properties: ['openFile'],
      filters: [
        { name: tr('Item-Management data'), extensions: ['db', 'sqlite'] },
        { name: tr('All files'), extensions: ['*'] },
      ],
    };
    const result = await (mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options));
    if (result.canceled || !result.filePaths[0]) return { restored: false };
    file = result.filePaths[0];
  }
  const bytes = fs.readFileSync(file);
  try {
    verifyDatabaseBytes(SQL, bytes);
  } catch (err) {
    throw new AppError('VALIDATION', (err as Error).message);
  }
  const candidate = new AppDatabase(SQL, bytes, null);
  try {
    if (!looksLikeAppDatabase(candidate)) throw new AppError('VALIDATION', tr('This file is not an Item-Management data file.'));
    if (currentVersion(candidate) > SCHEMA_VERSION) {
      throw new AppError('VALIDATION', tr('This backup was made by a newer version of Item-Management. Please update the program first.'));
    }
  } finally {
    candidate.close();
  }
  backups.create(db, 'safety');
  replaceDatabase(bytes);
  log.info(`Restored data from ${file}`);
  return { restored: true };
}

// ---------------------------------------------------------------- helpers for the UI

function appInfo(): AppInfo {
  let dbSize = 0;
  try {
    dbSize = fs.statSync(dbPath).size;
  } catch {
    /* not saved yet */
  }
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    osRelease: os.release(),
    dataDir,
    dbPath,
    backupsDir,
    dbSize,
    isEmpty: isDatabaseEmpty(db),
  };
}

/** Asks for a font file to add (Settings → Appearance). The self-check uses the font given by ITEM_MGMT_TEST_FONT. */
async function chooseFontFile(): Promise<string | null> {
  if (smokeDir && process.env.ITEM_MGMT_TEST_FONT) return process.env.ITEM_MGMT_TEST_FONT;
  const options: Electron.OpenDialogOptions = {
    title: tr('Choose a font file'),
    properties: ['openFile'],
    filters: [
      { name: tr('Fonts'), extensions: ['ttf', 'otf', 'woff', 'woff2'] },
      { name: tr('All files'), extensions: ['*'] },
    ],
  };
  const result = await (mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options));
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
}

function showSaveDialog(options: Electron.SaveDialogOptions): Promise<Electron.SaveDialogReturnValue> {
  return mainWindow ? dialog.showSaveDialog(mainWindow, options) : dialog.showSaveDialog(options);
}

function csvCell(value: string | number | null): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value);
  // Stop spreadsheet programs from treating text as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

async function exportCsv(input: CsvExportInput): Promise<{ path: string } | null> {
  const safeName = (input.defaultName || 'export').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
  const result = await showSaveDialog({
    title: tr('Export to Excel (CSV)'),
    defaultPath: path.join(app.getPath('documents'), `${safeName}.csv`),
    filters: [{ name: tr('CSV file (opens in Excel)'), extensions: ['csv'] }],
  });
  if (result.canceled || !result.filePath) return null;
  const lines = [input.headers, ...input.rows].map((row) => row.map(csvCell).join(','));
  fs.writeFileSync(result.filePath, `﻿${lines.join('\r\n')}\r\n`, 'utf8');
  return { path: result.filePath };
}

async function saveBackupAs(): Promise<{ path: string } | null> {
  const result = await showSaveDialog({
    title: tr('Save a copy of your data'),
    defaultPath: path.join(app.getPath('documents'), `Item-Management-backup-${todayLocal()}.db`),
    filters: [{ name: tr('Item-Management data'), extensions: ['db'] }],
  });
  if (result.canceled || !result.filePath) return null;
  writeFileAtomic(result.filePath, db.export());
  return { path: result.filePath };
}

/** Saves the page shown in the window (the Help guide) as a PDF file. Works offline. */
async function saveHelpPdf(): Promise<{ path: string } | null> {
  if (!mainWindow) return null;
  const result = await showSaveDialog({
    title: tr('Save the guide as PDF'),
    defaultPath: path.join(app.getPath('documents'), `${tr('Item-Management guide')}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return null;
  const pdf = await mainWindow.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
  });
  fs.writeFileSync(result.filePath, pdf);
  return { path: result.filePath };
}

/** PDF files saved from the window in this session: only these can be opened from the screens. */
const savedPdfs = new Set<string>();

/**
 * Saves what the window prints (for example a sale receipt: the screens show it for printing only) as a PDF
 * file. The self-checks save it in their folder without asking.
 */
async function savePrintPdf(name: string): Promise<{ path: string } | null> {
  if (!mainWindow) return null;
  const safeName = name.replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 100) || tr('Receipt');
  let filePath: string;
  if (smokeDir) {
    filePath = path.join(smokeDir, `${safeName}.pdf`);
  } else {
    const result = await showSaveDialog({
      title: tr('Save as PDF'),
      defaultPath: path.join(app.getPath('documents'), `${safeName}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return null;
    filePath = result.filePath;
  }
  const pdf = await mainWindow.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
  });
  fs.writeFileSync(filePath, pdf);
  savedPdfs.add(path.resolve(filePath));
  return { path: filePath };
}

function openPrintedFile(filePath: string): void {
  const target = path.resolve(filePath);
  if (!savedPdfs.has(target)) throw new AppError('VALIDATION', tr('Invalid request.'));
  void shell.openPath(target);
}

// ---------------------------------------------------------------- IPC

/**
 * True when a URL is the program's own page. File paths are compared after decoding, so user
 * folders with spaces, accents or non-Latin letters (common on Windows) are handled correctly.
 */
function isAppPage(url: string): boolean {
  if (devUrl) return url.startsWith(devUrl);
  if (!url.startsWith('file:')) return false;
  try {
    const target = fileURLToPath(url.split('#')[0].split('?')[0]);
    return path.normalize(target).toLowerCase() === path.normalize(indexHtml).toLowerCase();
  } catch {
    return false;
  }
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  return isAppPage(event.senderFrame?.url ?? '');
}

function registerIpc(handlers: Handlers): void {
  ipcMain.handle('api', async (event, method: unknown, arg: unknown): Promise<ApiResponse<unknown>> => {
    if (!isTrustedSender(event)) return { ok: false, error: { code: 'INTERNAL', message: tr('Request blocked.') } };
    if (typeof method !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, method)) {
      return { ok: false, error: { code: 'NOT_FOUND', message: `Unknown action: ${String(method)}` } };
    }
    try {
      const fn = handlers[method as keyof Handlers] as (a: unknown) => unknown;
      const data = await fn(arg);
      return { ok: true, data: data === undefined ? null : data };
    } catch (err) {
      if (err instanceof AppError) {
        return { ok: false, error: { code: err.code, message: err.message, fields: err.fields, duplicates: err.duplicates } };
      }
      log.error(`Action "${method}" failed`, err);
      return {
        ok: false,
        error: { code: 'INTERNAL', message: tr('Something went wrong. {detail}', { detail: (err as Error)?.message ?? String(err) }) },
      };
    }
  });
}

// ---------------------------------------------------------------- window

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    backgroundColor: '#f1f5f9',
    title: 'Item Management',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged || process.env.ITEM_MGMT_DEVTOOLS === '1',
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (smokeDir) {
      win.setSize(1366, 768);
      win.center();
    } else {
      win.maximize();
    }
    win.show();
  });

  // No pop-up windows and no web pages: the program works offline.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The window may only show the program itself (e.g. a dropped file must not replace it).
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppPage(url)) event.preventDefault();
  });
  win.webContents.on('render-process-gone', (_e, details) => log.error(`Window crashed: ${details.reason}`));

  // Right-click menu for copy / paste (Electron has none by default).
  win.webContents.on('context-menu', (_e, params) => {
    const template: Electron.MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      template.push(
        { role: 'undo', label: tr('Undo') },
        { role: 'redo', label: tr('Redo') },
        { type: 'separator' },
        { role: 'cut', label: tr('Cut') },
        { role: 'copy', label: tr('Copy') },
        { role: 'paste', label: tr('Paste') },
        { type: 'separator' },
        { role: 'selectAll', label: tr('Select all') },
      );
    } else if (params.selectionText) {
      template.push({ role: 'copy', label: tr('Copy') });
    }
    if (template.length) Menu.buildFromTemplate(template).popup({ window: win });
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(indexHtml);

  if (smokeDir) void (process.env.ITEM_MGMT_E2E === '1' ? runE2E(win, smokeDir) : runSmokeTest(win, smokeDir));
}

// ---------------------------------------------------------------- start

async function start(): Promise<void> {
  initLogger(path.join(dataDir, 'logs'));
  log.info(
    `Starting Item-Management ${app.getVersion()} on ${process.platform} ${os.release()} (Electron ${process.versions.electron})`,
  );

  // Languages first, so that every message below is shown in the user's language. This runs before
  // Chromium starts, so date boxes also use the date format of that language (for example 30.11.2026).
  const resourcesDir = findResourcesDir();
  languages = new LanguageManager({
    builtinDir: path.join(resourcesDir, 'languages'),
    userDir: path.join(dataDir, 'languages'),
    configPath,
    defaultConfigPath: path.join(resourcesDir, 'config.txt'),
  });
  try {
    languages.init();
  } catch (err) {
    log.error('Language files could not be prepared', err);
  }
  applyLanguage();
  const locale = languages.meta().locale;
  if (/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(locale)) app.commandLine.appendSwitch('lang', locale);

  await app.whenReady();
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

  // The program works fully offline: every request to the internet is blocked.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
    const dev = devUrl ? new URL(devUrl).host : null;
    let host = '';
    try {
      host = new URL(details.url).host;
    } catch {
      /* invalid address: blocked */
    }
    callback({ cancel: !(dev && host === dev) });
  });

  try {
    SQL = await loadSqlJs(path.join(__dirname, 'sql-wasm.wasm'));
  } catch (err) {
    log.error('Could not load the database engine', err);
    dialog.showErrorBox(tr('Item-Management cannot start'), `${tr('The database engine could not be loaded.')}\n\n${(err as Error).message}`);
    app.quit();
    return;
  }
  backups = new BackupManager(backupsDir);
  if (!openDatabaseWithRecovery()) {
    app.quit();
    return;
  }
  try {
    backups.autoDaily(db);
  } catch (err) {
    log.warn('Automatic backup failed', err);
  }
  applyPasswordReset();
  if (process.env.ITEM_MGMT_SEED === '1' && isDatabaseEmpty(db)) {
    seedDemoData(db);
    log.info('Sample data added');
  }

  registerIpc(
    createHandlers({
      db: () => db,
      appInfo,
      listBackups: () => backups.list(),
      createBackup: () => backups.create(db, 'manual'),
      saveBackupAs,
      restoreBackup,
      openBackupsFolder: () => {
        fs.mkdirSync(backupsDir, { recursive: true });
        void shell.openPath(backupsDir);
      },
      openDataFolder: () => void shell.openPath(dataDir),
      exportCsv,
      resetData: () => {
        backups.create(db, 'safety');
        replaceDatabase(null);
        log.info('All data erased (a safety backup was made first)');
      },
      i18nGet: i18nPayload,
      i18nSetLanguage: (code) => {
        languages.setLanguage(code);
        applyLanguage();
        return i18nPayload();
      },
      i18nReload: () => {
        languages.reload();
        applyLanguage();
        return i18nPayload();
      },
      i18nCreate: (input) => {
        languages.createLanguage(input);
        return i18nPayload();
      },
      i18nAddMissing: (code) => {
        const added = languages.addMissing(code);
        applyLanguage();
        return { added, payload: i18nPayload() };
      },
      openLanguagesFolder: () => void shell.openPath(languages.folder),
      openLanguageFile: (code) => {
        const file = languages.list().find((l) => l.code === code)?.file;
        if (file) void shell.openPath(file);
      },
      openConfig: () => void shell.openPath(configPath),
      configDefaults: () => languages.defaults(),
      saveHelpPdf,
      savePrintPdf,
      openPrintedFile,
      fonts,
      chooseFontFile,
      openFontsFolder: () => {
        fs.mkdirSync(fonts.folder, { recursive: true });
        void shell.openPath(fonts.folder);
      },
    }),
  );

  createWindow();
}

if (!app.requestSingleInstanceLock()) {
  // The program is already open: the running copy brings its window to the front.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    try {
      if (db && !db.inTransaction) db.persist();
    } catch (err) {
      log.error('Final save failed', err);
    }
  });
  process.on('uncaughtException', (err) => log.error('Uncaught error', err));
  void start();
}
