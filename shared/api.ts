// The complete list of operations the UI can ask the main process to perform.
// The main process implements every method; the UI gets a fully typed client.

import type {
  AnalysisOverview,
  AppInfo,
  AuthStatus,
  ChangePasswordInput,
  LoginInput,
  BackupInfo,
  CashflowSummary,
  ConfigDefaults,
  FontInfo,
  I18nPayload,
  Contact,
  ContactDetail,
  ContactInput,
  ContactListItem,
  ContactOption,
  ContactQuery,
  CsvExportInput,
  Currency,
  CurrencyInput,
  CurrencyRateInput,
  DashboardSummary,
  LedgerList,
  LedgerQuery,
  Material,
  MaterialCreateInput,
  MaterialDetail,
  MaterialInput,
  MaterialListItem,
  MaterialOption,
  MaterialQuery,
  OpenBills,
  Payment,
  PaymentInput,
  PeriodQuery,
  PriceAt,
  PriceInput,
  Purchase,
  PurchaseDetail,
  PurchaseInput,
  PurchaseList,
  PurchaseQuery,
  RestaurantAnalysis,
  Sale,
  SaleDescriptionHint,
  SaleDetail,
  SaleInput,
  SaleList,
  SaleQuery,
  Service,
  ServiceDetail,
  ServiceInput,
  ServiceListItem,
  ServiceOption,
  ServiceQuery,
  Settings,
  StockCountDetail,
  StockCountDraftLine,
  StockCountInput,
  StockCountSummary,
} from './types';

export interface ApiMethods {
  'app.info'(): AppInfo;

  // Login. Every other operation needs a logged-in user, except those of the login screen
  // (app.info, settings.get, appearance.fontData, i18n.get, i18n.setLanguage, data.openFolder).
  'auth.status'(): AuthStatus;
  'auth.login'(input: LoginInput): AuthStatus;
  'auth.logout'(): AuthStatus;
  'auth.changePassword'(input: ChangePasswordInput): AuthStatus;
  /** Keep the default password: the program stops asking to change it. */
  'auth.keepDefault'(): AuthStatus;

  'settings.get'(): Settings;

  // The currencies of orders, services, sales and payments, with their exchange rates to the main currency.
  'currencies.list'(): Currency[];
  'currencies.create'(input: CurrencyInput): Currency;
  'currencies.update'(args: { id: number; input: CurrencyInput }): Currency;
  'currencies.delete'(id: number): void;
  /** Makes a currency the main one: totals and reports are then in it (the rates are converted). */
  'currencies.makeDefault'(id: number): Currency;
  /** Sets the rates of currencies that have none yet (data from a version without exchange rates). */
  'currencies.setRates'(rates: CurrencyRateInput[]): Currency[];
  'settings.update'(patch: Partial<Settings>): Settings;

  // Fonts the user added (Settings → Appearance), kept in the "fonts" folder of the data folder.
  'appearance.fonts'(): FontInfo[];
  /** Asks for a font file (.ttf, .otf, .woff, .woff2) and copies it into the fonts folder (null: no file chosen). */
  'appearance.addFont'(): FontInfo | null;
  /** The bytes of a font of the fonts folder, to show it (also on the login screen). */
  'appearance.fontData'(file: string): { data: Uint8Array; variable: boolean };
  /** Deletes a font of the fonts folder; when it was in use, the standard font comes back. */
  'appearance.deleteFont'(file: string): Settings;
  'appearance.openFontsFolder'(): void;

  'dashboard.summary'(): DashboardSummary;

  'contacts.list'(query: ContactQuery): ContactListItem[];
  'contacts.options'(): ContactOption[];
  'contacts.get'(id: number): ContactDetail;
  'contacts.create'(input: ContactInput): Contact;
  'contacts.update'(args: { id: number; input: ContactInput }): Contact;
  'contacts.delete'(id: number): void;

  'materials.list'(query: MaterialQuery): MaterialListItem[];
  'materials.options'(): MaterialOption[];
  'materials.categories'(): string[];
  'materials.units'(): string[];
  'materials.get'(id: number): MaterialDetail;
  'materials.create'(input: MaterialCreateInput): Material;
  'materials.update'(args: { id: number; input: MaterialInput }): Material;
  'materials.delete'(id: number): void;
  'materials.priceAt'(args: { materialId: number; date: string }): PriceAt | null;
  'materials.pricesAt'(args: { materialIds: number[]; date: string }): Record<number, PriceAt | null>;
  'materials.addPrice'(input: PriceInput): void;
  'materials.deletePrice'(id: number): void;

  'purchases.list'(query: PurchaseQuery): PurchaseList;
  'purchases.get'(id: number): PurchaseDetail;
  'purchases.create'(input: PurchaseInput): Purchase;
  'purchases.update'(args: { id: number; input: PurchaseInput }): Purchase;
  /** With force, also when the stock would go below zero (the user confirmed). */
  'purchases.delete'(arg: number | { id: number; force?: boolean }): void;

  'services.list'(query: ServiceQuery): ServiceListItem[];
  'services.options'(): ServiceOption[];
  'services.get'(id: number): ServiceDetail;
  'services.create'(input: ServiceInput): Service;
  'services.update'(args: { id: number; input: ServiceInput }): Service;
  'services.delete'(id: number): void;

  'sales.list'(query: SaleQuery): SaleList;
  'sales.get'(id: number): SaleDetail;
  'sales.create'(input: SaleInput): Sale;
  'sales.update'(args: { id: number; input: SaleInput }): Sale;
  'sales.delete'(id: number): void;
  'sales.descriptions'(serviceId: number): SaleDescriptionHint[];

  'payments.list'(query: LedgerQuery): LedgerList;
  'payments.create'(input: PaymentInput): Payment;
  'payments.update'(args: { id: number; input: PaymentInput }): Payment;
  'payments.delete'(id: number): void;
  'payments.summary'(query: PeriodQuery): CashflowSummary;
  'payments.openBills'(): OpenBills;

  'analysis.overview'(query: PeriodQuery): AnalysisOverview;
  'analysis.restaurant'(args: PeriodQuery & { serviceId: number }): RestaurantAnalysis;

  'stock.list'(args: { serviceId?: number }): StockCountSummary[];
  'stock.get'(id: number): StockCountDetail;
  'stock.prepare'(args: { serviceId: number; date: string }): StockCountDraftLine[];
  'stock.create'(input: StockCountInput): StockCountSummary;
  'stock.delete'(id: number): void;

  'backup.list'(): BackupInfo[];
  'backup.create'(): BackupInfo;
  'backup.saveAs'(): { path: string } | null;
  'backup.restore'(args: { path?: string }): { restored: boolean };
  'backup.openFolder'(): void;
  'data.openFolder'(): void;
  'data.exportCsv'(input: CsvExportInput): { path: string } | null;
  'data.seedDemo'(): void;
  'data.reset'(args: { confirm: string }): void;

  'i18n.get'(): I18nPayload;
  'i18n.setLanguage'(code: string): I18nPayload;
  'i18n.reload'(): I18nPayload;
  'i18n.create'(input: { code: string; name: string; englishName?: string }): I18nPayload;
  'i18n.addMissing'(code: string): { added: number; payload: I18nPayload };
  'i18n.openFolder'(): void;
  'i18n.openFile'(code: string): void;
  'i18n.openConfig'(): void;
  'config.defaults'(): ConfigDefaults;
  'help.savePdf'(): { path: string } | null;
  /** Saves what the window prints (for example a sale receipt) as a PDF file; `name` is the suggested file name. */
  'print.savePdf'(args: { name: string }): { path: string } | null;
  /** Opens a PDF file saved by print.savePdf. */
  'print.openFile'(path: string): void;
}

export type ApiMethod = keyof ApiMethods;
export type ApiArgs<M extends ApiMethod> = Parameters<ApiMethods[M]>;
export type ApiResult<M extends ApiMethod> = ReturnType<ApiMethods[M]>;

/**
 * NOT_LOGGED_IN: the window is not logged in (any more); the UI shows the login screen.
 * CONFIRM: the change is possible, but the user must confirm it first (the call is repeated with force).
 * NOT_ENOUGH_STOCK: a sale needs more material than the stock (like VALIDATION, with field errors).
 */
export type ErrorCode =
  | 'NOT_LOGGED_IN'
  | 'VALIDATION'
  | 'DUPLICATE'
  | 'POSSIBLE_DUPLICATE'
  | 'CONFIRM'
  | 'NOT_ENOUGH_STOCK'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INTERNAL';

export interface ApiErrorPayload {
  code: ErrorCode;
  message: string;
  fields?: Record<string, string>;
  duplicates?: { id: number; label: string }[];
}

export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: ApiErrorPayload };

/** Methods that change data; the UI refreshes its lists after any of these succeed. */
export function isMutation(method: string): boolean {
  return /\.(create|update|delete|addPrice|deletePrice|makeDefault|setRates|restore|seedDemo|reset)$/.test(method);
}
