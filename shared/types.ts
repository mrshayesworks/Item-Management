// Data shapes exchanged between the main process and the UI.
// All money values are integer cents. Dates are 'YYYY-MM-DD'. Timestamps are ISO strings.

import type { ContactRole, PaymentMethod, ServiceType } from './constants';
import type { GroupBy } from './dates';

export type { ContactRole, PaymentMethod, ServiceType, GroupBy };

export type PaymentStatus = 'paid' | 'partial' | 'unpaid';
export type StatusFilter = PaymentStatus | 'open' | 'all';
export type Direction = 'in' | 'out';
export type PaymentKind = 'sale' | 'purchase' | 'other';

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
}

// ---------------------------------------------------------------- settings / app
export interface Settings {
  businessName: string;
  /** Shown on sale receipts (optional). */
  businessPhone: string;
  businessAddress: string;
  textSize: 'normal' | 'large' | 'xlarge';
  onboarded: boolean;
}

// ---------------------------------------------------------------- currencies
/**
 * Every amount is kept in its own currency (the one of the order, service, sale or payment). There are no
 * exchange rates: amounts in different currencies are never added together, so totals are lists by currency.
 */
export interface CurrencyAmount {
  currencyId: number;
  amount: number;
}

export interface Currency {
  id: number;
  code: string;
  symbol: string;
  position: 'before' | 'after';
  decimals: number;
  /** Offered in new records. */
  isActive: boolean;
  /** Chosen first in new orders, services and payments. */
  isDefault: boolean;
  /** Records that use it (orders, prices, services, sales, payments, stock counts). */
  useCount: number;
}

export interface CurrencyInput {
  code: string;
  symbol?: string | null;
  position?: 'before' | 'after';
  decimals?: number;
  isActive?: boolean;
  /** Make it the currency chosen first in new records. */
  isDefault?: boolean;
}

/** Login state of the window. */
export interface AuthStatus {
  loggedIn: boolean;
  /** The logged-in user, or the user to log in with. */
  username: string;
  /** The password is still the default one (admin123). */
  defaultPassword: boolean;
  /** The user chose to keep the default password: the program does not ask again. */
  keepDefault: boolean;
  /** Nobody has logged in yet: the login screen shows the default user name and password. */
  firstStart: boolean;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  repeatPassword: string;
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  platform: string;
  osRelease: string;
  dataDir: string;
  dbPath: string;
  backupsDir: string;
  dbSize: number;
  isEmpty: boolean;
}

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  createdAt: string;
  kind: 'auto' | 'manual' | 'safety';
}

// ---------------------------------------------------------------- contacts
export interface ContactInput {
  name: string;
  role: ContactRole;
  company?: string | null;
  job?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  force?: boolean;
}

export interface Contact {
  id: number;
  name: string;
  role: ContactRole;
  company: string | null;
  job: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What was sold to / bought from a contact, in one currency. */
export interface ContactBalance {
  currencyId: number;
  salesTotal: number;
  received: number;
  receivable: number;
  purchasesTotal: number;
  paid: number;
  payable: number;
  otherIn: number;
  otherOut: number;
}

export interface ContactStats {
  salesCount: number;
  purchasesCount: number;
  lastActivity: string | null;
  /** The amounts, by currency (only the currencies used with this contact). */
  balances: ContactBalance[];
}

export type ContactListItem = Contact & ContactStats;

export interface ContactQuery {
  search?: string;
  role?: ContactRole | 'all';
}

export interface ContactOption {
  id: number;
  name: string;
  role: ContactRole;
  company: string | null;
  phone: string | null;
  job: string | null;
}

export interface ContactDetail extends ContactListItem {
  sales: SaleListItem[];
  purchases: PurchaseListItem[];
  payments: LedgerItem[];
}

// ---------------------------------------------------------------- materials
export interface MaterialInput {
  name: string;
  unit: string;
  category?: string | null;
  defaultSupplierId?: number | null;
  defaultServiceId?: number | null;
  notes?: string | null;
}

export interface FirstPurchaseInput {
  supplierId?: number | null;
  serviceId?: number | null;
  orderDate: string;
  quantity: number;
  unitCost: number;
  /** The currency of the order (default: the default currency). */
  currencyId?: number | null;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  dueDate?: string | null;
  reference?: string | null;
}

export interface MaterialCreateInput extends MaterialInput {
  firstPurchase?: FirstPurchaseInput | null;
}

export interface Material {
  id: number;
  name: string;
  unit: string;
  category: string | null;
  defaultSupplierId: number | null;
  defaultServiceId: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MaterialListItem extends Material {
  supplierName: string | null;
  supplierCompany: string | null;
  supplierPhone: string | null;
  serviceName: string | null;
  serviceType: ServiceType | null;
  currentPrice: number | null;
  /** The currency of the current price. */
  currencyId: number | null;
  priceDate: string | null;
  previousPrice: number | null;
  previousCurrencyId: number | null;
  purchasedQty: number;
  usedQty: number;
  stockQty: number;
  lastCountDate: string | null;
  purchasesTotal: CurrencyAmount[];
  unpaidTotal: CurrencyAmount[];
  ordersCount: number;
  lastOrderDate: string | null;
}

export interface MaterialQuery {
  search?: string;
  category?: string;
  serviceId?: number | null;
}

export interface MaterialOption {
  id: number;
  name: string;
  unit: string;
  category: string | null;
  currentPrice: number | null;
  /** The currency of the current price. */
  currencyId: number | null;
  defaultSupplierId: number | null;
  defaultServiceId: number | null;
  /** Estimated stock (see MaterialListItem.stockQty). */
  stockQty: number;
}

export interface MaterialPrice {
  id: number;
  materialId: number;
  effectiveDate: string;
  unitCost: number;
  currencyId: number;
  source: 'manual' | 'purchase';
  purchaseId: number | null;
  note: string | null;
  createdAt: string;
}

export interface MaterialUsage {
  saleId: number;
  saleDate: string;
  serviceName: string;
  description: string | null;
  buyerName: string | null;
  quantity: number;
  unitCost: number;
  totalCost: number;
  currencyId: number;
}

export interface MaterialDetail extends MaterialListItem {
  prices: MaterialPrice[];
  purchases: PurchaseListItem[];
  usage: MaterialUsage[];
}

export interface PriceInput {
  materialId: number;
  effectiveDate: string;
  unitCost: number;
  currencyId?: number | null;
  note?: string | null;
}

/** The price of a material on a date, in the currency it was bought in. */
export interface PriceAt {
  unitCost: number;
  currencyId: number;
}

// ---------------------------------------------------------------- purchases (material orders)
export interface PurchaseInput {
  materialId: number;
  supplierId?: number | null;
  serviceId?: number | null;
  orderDate: string;
  quantity: number;
  unitCost: number;
  /** The currency of the order: price, total and payments (default: the default currency). */
  currencyId?: number | null;
  paymentMethod: PaymentMethod;
  /** Only used when creating: the amount paid at the time of the order. */
  amountPaid?: number;
  dueDate?: string | null;
  reference?: string | null;
  notes?: string | null;
  force?: boolean;
}

export interface PurchaseListItem {
  id: number;
  materialId: number;
  materialName: string;
  unit: string;
  supplierId: number | null;
  supplierName: string | null;
  supplierCompany: string | null;
  supplierPhone: string | null;
  serviceId: number | null;
  serviceName: string | null;
  serviceType: ServiceType | null;
  orderDate: string;
  quantity: number;
  unitCost: number;
  total: number;
  paid: number;
  balance: number;
  /** The currency of unitCost, total, paid and balance. */
  currencyId: number;
  status: PaymentStatus;
  overdue: boolean;
  paymentMethod: PaymentMethod;
  dueDate: string | null;
  reference: string | null;
  notes: string | null;
  createdAt: string;
}

export interface PurchaseQuery extends PageQuery {
  from?: string;
  to?: string;
  search?: string;
  status?: StatusFilter;
  materialId?: number;
  supplierId?: number;
  serviceId?: number;
}

/** Totals of a list, in one currency. */
export interface MoneySummary {
  currencyId: number;
  count: number;
  total: number;
  paid: number;
  balance: number;
}

export interface PurchaseList extends Paged<PurchaseListItem> {
  /** By currency. */
  summary: MoneySummary[];
}

export interface PurchaseDetail extends PurchaseListItem {
  payments: Payment[];
}

// ---------------------------------------------------------------- services (catalog)
export interface ServiceMaterialInput {
  materialId: number;
  quantity: number;
}

export interface ServiceInput {
  name: string;
  type: ServiceType;
  category?: string | null;
  unit?: string | null;
  defaultPrice: number;
  /** The currency of the price (default: the default currency). */
  currencyId?: number | null;
  description?: string | null;
  isActive?: boolean;
  materials?: ServiceMaterialInput[];
}

export interface Service {
  id: number;
  name: string;
  type: ServiceType;
  category: string | null;
  unit: string | null;
  defaultPrice: number;
  /** The currency of the price, and of new sales of the service. */
  currencyId: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceListItem extends Service {
  salesCount: number;
  revenueTotal: CurrencyAmount[];
  monthRevenue: CurrencyAmount[];
  lastSaleDate: string | null;
  materialsCount: number;
}

export interface ServiceQuery {
  search?: string;
  type?: ServiceType | 'all';
  includeInactive?: boolean;
}

export interface ServiceOption {
  id: number;
  name: string;
  type: ServiceType;
  defaultPrice: number;
  currencyId: number;
  unit: string | null;
  isActive: boolean;
}

export interface ServiceMaterial {
  materialId: number;
  materialName: string;
  unit: string;
  quantity: number;
  currentPrice: number | null;
  currencyId: number | null;
}

export interface ServiceDetail extends ServiceListItem {
  materials: ServiceMaterial[];
}

// ---------------------------------------------------------------- sales (service records)
export interface SaleMaterialInput {
  materialId: number;
  quantity: number;
  unitCost: number;
  /** The currency of the cost: the one the material was bought in (default: its price on the sale date). */
  currencyId?: number | null;
  /**
   * The cost is the material's price on the sale date (not typed by the user): when a new order saved
   * with the sale changes that price, the cost follows it.
   */
  followPrice?: boolean;
}

/**
 * Material bought for a sale that needs more than the stock, recorded together with the sale:
 * added to an existing order (at its price), or as a new order.
 */
export interface RestockInput {
  materialId: number;
  /** Add the quantity to this order. Without it, a new order is recorded. */
  addToPurchaseId?: number | null;
  quantity: number;
  /** The seller of a new order, or of an existing order that has none yet. */
  supplierId?: number | null;
  /** New order only (the date defaults to the sale date). */
  unitCost?: number;
  currencyId?: number | null;
  orderDate?: string;
  paymentMethod?: PaymentMethod;
  amountPaid?: number;
  dueDate?: string | null;
}

export interface SaleInput {
  serviceId: number;
  saleDate: string;
  buyerId?: number | null;
  sellerId?: number | null;
  description?: string | null;
  quantity: number;
  unitPrice: number;
  discount?: number;
  paymentMethod: PaymentMethod;
  /** Only used when creating: the amount received at the time of the sale. */
  amountPaid?: number;
  dueDate?: string | null;
  reference?: string | null;
  notes?: string | null;
  materials?: SaleMaterialInput[];
  /** Orders for the materials that are missing in stock, saved together with the sale. */
  restock?: RestockInput[];
  /** The currency of the sale: price, discount, total and payments (default: the currency of the service). */
  currencyId?: number | null;
  force?: boolean;
}

export interface SaleListItem {
  id: number;
  serviceId: number;
  serviceName: string;
  serviceType: ServiceType;
  saleDate: string;
  buyerId: number | null;
  buyerName: string | null;
  buyerCompany: string | null;
  buyerPhone: string | null;
  sellerId: number | null;
  sellerName: string | null;
  sellerCompany: string | null;
  description: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
  /** The cost of the materials bought in the currency of the sale. */
  materialCost: number;
  /** The cost of materials bought in other currencies (they cannot be taken from the price: no exchange rates). */
  otherCosts: CurrencyAmount[];
  /** total − materialCost (normal services; restaurant costs are analysed per period). */
  profit: number;
  paid: number;
  balance: number;
  /** The currency of unitPrice, discount, total, materialCost, profit, paid and balance. */
  currencyId: number;
  status: PaymentStatus;
  overdue: boolean;
  paymentMethod: PaymentMethod;
  dueDate: string | null;
  reference: string | null;
  notes: string | null;
  createdAt: string;
}

export interface SaleQuery extends PageQuery {
  from?: string;
  to?: string;
  search?: string;
  serviceId?: number;
  serviceType?: ServiceType | 'all';
  buyerId?: number;
  contactId?: number;
  status?: StatusFilter;
}

/** Totals of a list of sales in one currency: sales made in it, and the materials bought in it. */
export interface SaleSummary extends MoneySummary {
  materialCost: number;
  profit: number;
}

export interface SaleList extends Paged<SaleListItem> {
  /** By currency. */
  summary: SaleSummary[];
}

export interface SaleMaterialLine {
  id: number;
  materialId: number;
  materialName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  currencyId: number;
}

export interface SaleDetail extends SaleListItem {
  materials: SaleMaterialLine[];
  payments: Payment[];
}

export interface SaleDescriptionHint {
  description: string;
  unitPrice: number;
  currencyId: number;
  count: number;
}

// ---------------------------------------------------------------- payments / transactions
export interface Payment {
  id: number;
  direction: Direction;
  paymentDate: string;
  amount: number;
  method: PaymentMethod;
  saleId: number | null;
  purchaseId: number | null;
  contactId: number | null;
  serviceId: number | null;
  category: string | null;
  note: string | null;
  createdAt: string;
  /** The currency of the amount (the one of its sale or order). */
  currencyId: number;
}

export interface PaymentInput {
  /** Required for "other" income/expense entries; ignored for sale/purchase payments. */
  direction?: Direction;
  paymentDate: string;
  /** In the currency of the sale or order it pays. */
  amount: number;
  /** Other income / expense only (a payment of a sale or an order is in its currency). Default: the default currency. */
  currencyId?: number | null;
  method: PaymentMethod;
  saleId?: number | null;
  purchaseId?: number | null;
  contactId?: number | null;
  serviceId?: number | null;
  category?: string | null;
  note?: string | null;
}

export interface LedgerItem {
  id: number;
  direction: Direction;
  kind: PaymentKind;
  paymentDate: string;
  amount: number;
  method: PaymentMethod;
  saleId: number | null;
  purchaseId: number | null;
  contactId: number | null;
  contactName: string | null;
  contactCompany: string | null;
  serviceId: number | null;
  serviceName: string | null;
  serviceType: ServiceType | null;
  category: string | null;
  note: string | null;
  description: string;
  createdAt: string;
  currencyId: number;
}

export interface LedgerQuery extends PageQuery {
  from?: string;
  to?: string;
  search?: string;
  direction?: Direction | 'all';
  kind?: PaymentKind | 'all';
  method?: PaymentMethod | 'all';
  serviceId?: number;
  contactId?: number;
}

export interface LedgerTotals {
  currencyId: number;
  count: number;
  moneyIn: number;
  moneyOut: number;
  net: number;
}

export interface LedgerList extends Paged<LedgerItem> {
  /** By currency. */
  totals: LedgerTotals[];
}

export interface PeriodQuery {
  from: string;
  to: string;
  groupBy: GroupBy;
  /** Reports show one currency at a time (default: the default currency). */
  currencyId?: number | null;
}

/** A report in one currency, and the currencies that have records in the period (to switch to). */
export interface CurrencyReport {
  currencyId: number;
  currencies: number[];
}

export interface CashflowSummary extends CurrencyReport {
  totals: {
    moneyIn: number;
    moneyOut: number;
    net: number;
    salesIn: number;
    purchasesOut: number;
    otherIn: number;
    otherOut: number;
  };
  byMethod: { method: PaymentMethod; moneyIn: number; moneyOut: number }[];
  byService: { serviceId: number | null; serviceName: string; serviceType: ServiceType | null; moneyIn: number; moneyOut: number }[];
  byCategory: { category: string; direction: Direction; amount: number }[];
  series: { key: string; label: string; moneyIn: number; moneyOut: number; net: number }[];
  receivable: number;
  payable: number;
  overdueReceivable: number;
  overduePayable: number;
}

export interface OpenBill {
  kind: 'sale' | 'purchase';
  id: number;
  date: string;
  dueDate: string | null;
  overdue: boolean;
  description: string;
  serviceName: string | null;
  contactId: number | null;
  contactName: string | null;
  contactCompany: string | null;
  contactPhone: string | null;
  total: number;
  paid: number;
  balance: number;
  currencyId: number;
}

export interface OpenBills {
  receivables: OpenBill[];
  payables: OpenBill[];
}

// ---------------------------------------------------------------- analysis
export type CostMethod = 'usage' | 'purchases' | 'inventory';

export interface ServiceAnalysisRow {
  serviceId: number;
  serviceName: string;
  serviceType: ServiceType;
  isActive: boolean;
  salesCount: number;
  revenue: number;
  materialCost: number;
  costMethod: CostMethod;
  grossProfit: number;
  margin: number | null;
  costPct: number | null;
  purchased: number;
  otherIncome: number;
  otherExpenses: number;
  netProfit: number;
  received: number;
  outstanding: number;
}

export interface AnalysisOverview extends CurrencyReport {
  period: { from: string; to: string; groupBy: GroupBy; days: number };
  totals: {
    revenue: number;
    materialCost: number;
    grossProfit: number;
    margin: number | null;
    otherIncome: number;
    otherExpenses: number;
    netProfit: number;
    purchased: number;
    purchasedUnassigned: number;
    moneyIn: number;
    moneyOut: number;
    salesCount: number;
  };
  byType: { type: ServiceType; revenue: number; materialCost: number; grossProfit: number; salesCount: number; purchased: number }[];
  services: ServiceAnalysisRow[];
  series: { key: string; label: string; revenue: number; materialCost: number; purchased: number; grossProfit: number }[];
  topMaterials: { materialId: number; materialName: string; unit: string; quantity: number; amount: number; share: number }[];
}

export interface RestaurantAnalysis extends CurrencyReport {
  service: { id: number; name: string };
  period: { from: string; to: string; groupBy: GroupBy; days: number };
  sales: number;
  salesCount: number;
  avgSale: number;
  activeDays: number;
  avgDailySales: number;
  purchases: number;
  costMethod: 'inventory' | 'purchases';
  openingStock: { date: string; value: number } | null;
  closingStock: { date: string; value: number } | null;
  cogs: number;
  foodCostPct: number | null;
  grossProfit: number;
  otherIncome: number;
  otherExpenses: number;
  netProfit: number;
  received: number;
  outstanding: number;
  byMethod: { method: PaymentMethod; amount: number }[];
  series: { key: string; label: string; sales: number; purchases: number; costPct: number | null }[];
  byWeekday: { day: number; label: string; sales: number; days: number; average: number }[];
  topMaterials: { materialId: number; materialName: string; unit: string; quantity: number; amount: number; share: number }[];
  stockCounts: StockCountSummary[];
}

// ---------------------------------------------------------------- stock counts (periodic inventory)
export interface StockCountSummary {
  id: number;
  serviceId: number;
  serviceName: string;
  countDate: string;
  /** The value of the stock, by currency (each material at its price, in the currency it was bought in). */
  values: CurrencyAmount[];
  lineCount: number;
  notes: string | null;
  createdAt: string;
}

export interface StockCountLine {
  materialId: number;
  materialName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  value: number;
  currencyId: number;
}

export interface StockCountDetail extends StockCountSummary {
  lines: StockCountLine[];
}

export interface StockCountDraftLine {
  materialId: number;
  materialName: string;
  unit: string;
  category: string | null;
  unitCost: number | null;
  currencyId: number | null;
  lastCountQty: number | null;
  lastCountDate: string | null;
  purchasedSince: number;
}

export interface StockCountInput {
  serviceId: number;
  countDate: string;
  notes?: string | null;
  lines: { materialId: number; quantity: number }[];
}

// ---------------------------------------------------------------- dashboard
/** The figures of the home page in one currency. */
export interface DashboardMoney {
  currencyId: number;
  month: {
    revenue: number;
    materialCost: number;
    grossProfit: number;
    moneyIn: number;
    moneyOut: number;
    salesCount: number;
    purchased: number;
  };
  todayStats: { revenue: number; moneyIn: number; moneyOut: number; salesCount: number };
  receivable: number;
  payable: number;
  series: { key: string; label: string; revenue: number; purchased: number }[];
}

export interface DashboardSummary {
  today: string;
  month: { from: string; to: string };
  /** By currency: the default currency first, then the others that have records. */
  money: DashboardMoney[];
  overdueCount: number;
  recentSales: SaleListItem[];
  recentPurchases: PurchaseListItem[];
  overdue: OpenBill[];
  counts: { materials: number; services: number; contacts: number; sales: number };
  restaurants: { id: number; name: string }[];
}

// ---------------------------------------------------------------- misc
export interface CsvExportInput {
  defaultName: string;
  headers: string[];
  rows: (string | number | null)[][];
}

export interface DuplicateInfo {
  id: number;
  label: string;
}

/** Returned after creating or updating a purchase / sale. */
export type Purchase = PurchaseListItem;
export type Sale = SaleListItem;

// ---------------------------------------------------------------- languages & local settings
export interface LanguageInfo {
  code: string;
  name: string;
  englishName: string;
  locale: string;
  /** Shipped with the program. */
  builtin: boolean;
  /** The editable language file on this computer. */
  file: string | null;
  problems: { line: number; message: string; params?: Record<string, string> }[];
  translated: number;
  total: number;
}

export interface I18nPayload {
  language: string;
  locale: string;
  messages: Record<string, string>;
  languages: LanguageInfo[];
  folder: string;
  configPath: string;
  badFileNames: string[];
}

/** Defaults shipped with the program (resources/config.txt), used on the first-start screen. */
export interface ConfigDefaults {
  language: string;
  currencySymbol: string;
  currencyPosition: 'before' | 'after';
  currencyDecimals: number;
  textSize: 'normal' | 'large' | 'xlarge';
}
