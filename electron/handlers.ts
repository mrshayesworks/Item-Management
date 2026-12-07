import type { ApiMethods } from '../shared/api';
import { DEFAULT_FONT } from '../shared/theme';
import type { AppInfo, BackupInfo, ConfigDefaults, CsvExportInput, I18nPayload } from '../shared/types';
import type { AppDatabase } from './db/database';
import type { FontStore } from './fonts';
import { analysisOverview, restaurantAnalysis } from './services/analysis';
import { authStatus, changePassword, keepDefaultPassword, login, sessionUser, type Session } from './services/auth';
import { AppError } from './services/common';
import { tr } from './translate';
import { contactOptions, createContact, deleteContact, getContact, listContacts, updateContact } from './services/contacts';
import { createCurrency, deleteCurrency, listCurrencies, makeDefaultCurrency, setCurrencyRates, updateCurrency } from './services/currencies';
import { dashboardSummary } from './services/dashboard';
import { isDatabaseEmpty, seedDemoData } from './services/demo';
import {
  addPrice,
  createMaterial,
  deleteMaterial,
  deletePrice,
  getMaterial,
  listMaterials,
  materialCategories,
  materialOptions,
  materialUnits,
  priceAt,
  pricesAt,
  updateMaterial,
} from './services/materials';
import {
  cashflowSummary,
  createPayment,
  deletePayment,
  listLedger,
  openBills,
  updatePayment,
} from './services/payments';
import { createPurchase, deletePurchase, getPurchase, listPurchases, updatePurchase } from './services/purchases';
import { createSale, deleteSale, getSale, listSales, saleDescriptions, updateSale } from './services/sales';
import { createService, deleteService, getService, listServices, serviceOptions, updateService } from './services/services';
import { getSettings, updateSettings } from './services/settings';
import { createStockCount, deleteStockCount, getStockCount, listStockCounts, prepareStockCount } from './services/stock';

export interface HandlerContext {
  db(): AppDatabase;
  appInfo(): AppInfo;
  listBackups(): BackupInfo[];
  createBackup(): BackupInfo;
  saveBackupAs(): Promise<{ path: string } | null>;
  restoreBackup(path?: string): Promise<{ restored: boolean }>;
  openBackupsFolder(): void;
  openDataFolder(): void;
  exportCsv(input: CsvExportInput): Promise<{ path: string } | null>;
  resetData(): void;
  i18nGet(): I18nPayload;
  i18nSetLanguage(code: string): I18nPayload;
  i18nReload(): I18nPayload;
  i18nCreate(input: { code: string; name: string; englishName?: string }): I18nPayload;
  i18nAddMissing(code: string): { added: number; payload: I18nPayload };
  openLanguagesFolder(): void;
  openLanguageFile(code: string): void;
  openConfig(): void;
  configDefaults(): ConfigDefaults;
  saveHelpPdf(): Promise<{ path: string } | null>;
  savePrintPdf(name: string): Promise<{ path: string } | null>;
  openPrintedFile(path: string): void;
  /** The fonts the user added (the "fonts" folder of the data folder). */
  fonts: FontStore;
  /** Asks the user for a font file (null: no file chosen). */
  chooseFontFile(): Promise<string | null>;
  openFontsFolder(): void;
}

export type Handlers = {
  [M in keyof ApiMethods]: (...args: Parameters<ApiMethods[M]>) => ReturnType<ApiMethods[M]> | Promise<ReturnType<ApiMethods[M]>>;
};

// ---- guards for values coming from the UI
function id(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new AppError('VALIDATION', tr('Invalid record.'));
  }
  return value;
}

function obj<T>(value: unknown): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('VALIDATION', tr('Invalid request.'));
  return value as T;
}

function opt<T>(value: unknown): T {
  return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as T;
}

/** What the login screen may ask before anybody is logged in. */
// (data.openFolder: for "Forgot the password?", which explains how to reset it in config.txt;
// appearance.fontData: the login screen is shown in the font chosen in Settings.)
const PUBLIC_METHODS = new Set<string>([
  'app.info',
  'settings.get',
  'appearance.fontData',
  'i18n.get',
  'i18n.setLanguage',
  'data.openFolder',
  'auth.status',
  'auth.login',
  'auth.logout',
]);

export function createHandlers(ctx: HandlerContext): Handlers {
  const db = () => ctx.db();
  // The logged-in user of the window. It lives in the main process only, so the screens cannot fake it.
  let session: Session | null = null;
  const requireSession = (): Session => {
    if (!session || !sessionUser(db(), session)) {
      session = null;
      throw new AppError('NOT_LOGGED_IN', tr('Please log in again.'));
    }
    return session;
  };
  const handlers: Handlers = {
    'app.info': () => ctx.appInfo(),

    'auth.status': () => authStatus(db(), session),
    'auth.login': (input) => {
      session = login(db(), obj(input));
      return authStatus(db(), session);
    },
    'auth.logout': () => {
      session = null;
      return authStatus(db(), session);
    },
    'auth.changePassword': (input) => {
      changePassword(db(), requireSession(), obj(input));
      return authStatus(db(), session);
    },
    'auth.keepDefault': () => {
      keepDefaultPassword(db(), requireSession());
      return authStatus(db(), session);
    },

    'settings.get': () => getSettings(db()),
    'settings.update': (patch) => updateSettings(db(), opt(patch)),
    'appearance.fonts': () => ctx.fonts.list(),
    'appearance.addFont': async () => {
      const file = await ctx.chooseFontFile();
      return file ? ctx.fonts.add(file) : null;
    },
    'appearance.fontData': (file) => ctx.fonts.read(file),
    'appearance.deleteFont': (file) => {
      ctx.fonts.remove(file);
      // The font in use is gone: the standard font comes back.
      if (getSettings(db()).font === `file:${String(file)}`) return updateSettings(db(), { font: DEFAULT_FONT });
      return getSettings(db());
    },
    'appearance.openFontsFolder': () => ctx.openFontsFolder(),
    'currencies.list': () => listCurrencies(db()),
    'currencies.create': (input) => createCurrency(db(), obj(input)),
    'currencies.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updateCurrency(db(), id(a.id), obj(a.input));
    },
    'currencies.delete': (cid) => deleteCurrency(db(), id(cid)),
    'currencies.makeDefault': (cid) => makeDefaultCurrency(db(), id(cid)),
    'currencies.setRates': (rates) => setCurrencyRates(db(), Array.isArray(rates) ? rates : []),
    'dashboard.summary': () => dashboardSummary(db()),

    'contacts.list': (q) => listContacts(db(), opt(q)),
    'contacts.options': () => contactOptions(db()),
    'contacts.get': (cid) => getContact(db(), id(cid)),
    'contacts.create': (input) => createContact(db(), obj(input)),
    'contacts.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updateContact(db(), id(a.id), obj(a.input));
    },
    'contacts.delete': (cid) => deleteContact(db(), id(cid)),

    'materials.list': (q) => listMaterials(db(), opt(q)),
    'materials.options': () => materialOptions(db()),
    'materials.categories': () => materialCategories(db()),
    'materials.units': () => materialUnits(db()),
    'materials.get': (mid) => getMaterial(db(), id(mid)),
    'materials.create': (input) => createMaterial(db(), obj(input)),
    'materials.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updateMaterial(db(), id(a.id), obj(a.input));
    },
    'materials.delete': (mid) => deleteMaterial(db(), id(mid)),
    'materials.priceAt': (args) => {
      const a = obj<{ materialId: number; date: string }>(args);
      return priceAt(db(), id(a.materialId), String(a.date));
    },
    'materials.pricesAt': (args) => {
      const a = obj<{ materialIds: number[]; date: string }>(args);
      return pricesAt(db(), Array.isArray(a.materialIds) ? a.materialIds : [], String(a.date));
    },
    'materials.addPrice': (input) => addPrice(db(), obj(input)),
    'materials.deletePrice': (pid) => deletePrice(db(), id(pid)),

    'purchases.list': (q) => listPurchases(db(), opt(q)),
    'purchases.get': (pid) => getPurchase(db(), id(pid)),
    'purchases.create': (input) => createPurchase(db(), obj(input)),
    'purchases.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updatePurchase(db(), id(a.id), obj(a.input));
    },
    'purchases.delete': (arg) =>
      typeof arg === 'number' ? deletePurchase(db(), id(arg)) : deletePurchase(db(), id(arg?.id), arg?.force === true),

    'services.list': (q) => listServices(db(), opt(q)),
    'services.options': () => serviceOptions(db()),
    'services.get': (sid) => getService(db(), id(sid)),
    'services.create': (input) => createService(db(), obj(input)),
    'services.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updateService(db(), id(a.id), obj(a.input));
    },
    'services.delete': (sid) => deleteService(db(), id(sid)),

    'sales.list': (q) => listSales(db(), opt(q)),
    'sales.get': (sid) => getSale(db(), id(sid)),
    'sales.create': (input) => createSale(db(), obj(input)),
    'sales.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updateSale(db(), id(a.id), obj(a.input));
    },
    'sales.delete': (sid) => deleteSale(db(), id(sid)),
    'sales.descriptions': (sid) => saleDescriptions(db(), id(sid)),

    'payments.list': (q) => listLedger(db(), opt(q)),
    'payments.create': (input) => createPayment(db(), obj(input)),
    'payments.update': (args) => {
      const a = obj<{ id: number; input: unknown }>(args);
      return updatePayment(db(), id(a.id), obj(a.input));
    },
    'payments.delete': (pid) => deletePayment(db(), id(pid)),
    'payments.summary': (q) => cashflowSummary(db(), obj(q)),
    'payments.openBills': () => openBills(db()),

    'analysis.overview': (q) => analysisOverview(db(), obj(q)),
    'analysis.restaurant': (args) => {
      const a = obj<{ serviceId: number }>(args);
      return restaurantAnalysis(db(), { ...obj(args), serviceId: id(a.serviceId) });
    },

    'stock.list': (args) => listStockCounts(db(), opt(args)),
    'stock.get': (sid) => getStockCount(db(), id(sid)),
    'stock.prepare': (args) => prepareStockCount(db(), obj(args)),
    'stock.create': (input) => createStockCount(db(), obj(input)),
    'stock.delete': (sid) => deleteStockCount(db(), id(sid)),

    'backup.list': () => ctx.listBackups(),
    'backup.create': () => ctx.createBackup(),
    'backup.saveAs': () => ctx.saveBackupAs(),
    'backup.restore': (args) => ctx.restoreBackup(opt<{ path?: string }>(args).path),
    'backup.openFolder': () => ctx.openBackupsFolder(),
    'data.openFolder': () => ctx.openDataFolder(),
    'data.exportCsv': (input) => {
      const i = obj<CsvExportInput>(input);
      if (!Array.isArray(i.headers) || !Array.isArray(i.rows)) throw new AppError('VALIDATION', tr('Nothing to export.'));
      return ctx.exportCsv(i);
    },
    'data.seedDemo': () => seedDemoData(db()),
    'data.reset': (args) => {
      if (opt<{ confirm?: string }>(args).confirm !== 'DELETE') {
        throw new AppError('VALIDATION', tr('Type DELETE to confirm.'), { confirm: tr('Type DELETE in capital letters.') });
      }
      ctx.resetData();
    },

    'i18n.get': () => ctx.i18nGet(),
    'i18n.setLanguage': (code) => ctx.i18nSetLanguage(String(code ?? '')),
    'i18n.reload': () => ctx.i18nReload(),
    'i18n.create': (input) => ctx.i18nCreate(obj(input)),
    'i18n.addMissing': (code) => ctx.i18nAddMissing(String(code ?? '')),
    'i18n.openFolder': () => ctx.openLanguagesFolder(),
    'i18n.openFile': (code) => ctx.openLanguageFile(String(code ?? '')),
    'i18n.openConfig': () => ctx.openConfig(),
    'config.defaults': () => ctx.configDefaults(),
    'help.savePdf': () => ctx.saveHelpPdf(),
    'print.savePdf': (args) => ctx.savePrintPdf(String(obj<{ name?: unknown }>(args).name ?? '')),
    'print.openFile': (filePath) => ctx.openPrintedFile(String(filePath ?? '')),
  };
  // Everything else needs a logged-in user.
  const guarded = handlers as unknown as Record<string, (arg: unknown) => unknown>;
  for (const method of Object.keys(guarded)) {
    if (PUBLIC_METHODS.has(method)) continue;
    const fn = guarded[method];
    guarded[method] = (arg) => {
      requireSession();
      return fn(arg);
    };
  }
  return handlers;
}

export { isDatabaseEmpty };
