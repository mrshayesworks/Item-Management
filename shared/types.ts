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
/** The size of all text and buttons (Settings → Appearance). */
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge' | 'xxlarge';

export interface Settings {
  businessName: string;
  /** Shown on sale receipts (optional). */
  businessPhone: string;
  businessAddress: string;
  // The look of the program (shared/theme.ts). It belongs to this computer, like the language: it stays when the
  // data is replaced by a backup or erased.
  textSize: TextSize;
  /** A ready-made theme color (indigo, blue…) or a color of the user's own (#rrggbb). */
  themeColor: string;
  /** The menu on the left takes a dark shade of the theme color (otherwise dark gray). */
  sideMenuColored: boolean;
  /** "default" (Inter), "system:<Windows font>" or "file:<file in the fonts folder>" (a font the user added). */
  font: string;
  onboarded: boolean;
}

/** A font the user added (a file in the "fonts" folder of the data folder). */
export interface FontInfo {
  /** The file name: what the settings keep ("file:<file>"). */
  file: string;
  /** The name written in the font ("Comic Sans MS", "Roboto Bold"…), or the file name. */
  name: string;
  format: 'truetype' | 'opentype' | 'woff' | 'woff2';
  /** One file with every weight (a variable font): bold text then uses its own bold letters. */
  variable: boolean;
  size: number;
}

// ---------------------------------------------------------------- currencies
/**
 * Every order, service, sale and payment keeps the currency it was made in. One currency is the main (default)
 * currency: totals, the home page, transactions and analysis are in it. Every other currency has an exchange rate
 * (the value of 1 unit in the main currency), and every order, sale and payment keeps the rate it was made at,
 * so changing a rate later only changes new records.
 */
export interface Currency {
  id: number;
  code: string;
  symbol: string;
  position: 'before' | 'after';
  decimals: number;
  /** The value of 1 unit in the main currency: 1 for the main currency; null: not set yet (older data). */
  rate: number | null;
  /** Offered in new records. */
  isActive: boolean;
  /** The main currency: chosen first in new records, and the currency of totals and reports. */
  isDefault: boolean;
  /** Records that use it (orders, prices, services, sales, payments, stock counts). */
  useCount: number;
}

export interface CurrencyInput {
  code: string;
  symbol?: string | null;
  position?: 'before' | 'after';
  decimals?: number;
  /** The value of 1 unit in the main currency (required, except for the main currency). */
  rate?: number | null;
  isActive?: boolean;
  /** Make it the main currency (the rates of the others are converted). */
  isDefault?: boolean;
}

/** The rates of currencies that have none yet (data from a version without exchange rates). */
export interface CurrencyRateInput {
  currencyId: number;
  rate: number;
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

/** What was sold to / bought from a contact, in the main currency (each record at its own rate). */
export interface ContactBalance {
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
  balance: ContactBalance;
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
  /** The currency of the order (default: the currency the material was last bought in, else the main currency). */
  currencyId?: number | null;
  /** The exchange rate of the order (default: the rate of its currency). */
  rate?: number | null;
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
  /** In the main currency (each order at its own rate). */
  purchasesTotal: number;
  unpaidTotal: number;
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
  /** The exchange rate it was made at: the value of 1 unit of its currency in the main currency (null: not set yet). */
  rate: number | null;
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
  /** The exchange rate of the order (default: the rate of its currency). */
  rate?: number | null;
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
  /** The exchange rate it was made at: the value of 1 unit of its currency in the main currency (null: not set yet). */
  rate: number | null;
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

/** Totals of a list, in the main currency (each record at its own rate). */
export interface MoneySummary {
  count: number;
  total: number;
  paid: number;
  balance: number;
}

export interface PurchaseList extends Paged<PurchaseListItem> {
  summary: MoneySummary;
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
  /** In the main currency (each sale at its own rate). */
  revenueTotal: number;
  monthRevenue: number;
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
  rate?: number | null;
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
  /** The exchange rate of the sale (default: the rate of its currency). */
  rate?: number | null;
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
  /** The cost of the materials, in the currency of the sale (materials bought in another currency are converted). */
  materialCost: number;
  /** total − materialCost (normal services; restaurant costs are analysed per period). */
  profit: number;
  paid: number;
  balance: number;
  /** The currency of unitPrice, discount, total, materialCost, profit, paid and balance. */
  currencyId: number;
  /** The exchange rate it was made at: the value of 1 unit of its currency in the main currency (null: not set yet). */
  rate: number | null;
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

/** Totals of a list of sales, in the main currency. */
export interface SaleSummary extends MoneySummary {
  materialCost: number;
  profit: number;
}

export interface SaleList extends Paged<SaleListItem> {
  summary: SaleSummary;
}

export interface SaleMaterialLine {
  id: number;
  materialId: number;
  materialName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  /** The currency the material was bought in. */
  currencyId: number;
  /** The exchange rate it was made at: the value of 1 unit of its currency in the main currency (null: not set yet). */
  rate: number | null;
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
  /** The exchange rate: the one of its sale or order, or its own for other income / expenses. */
  rate: number | null;
}

export interface PaymentInput {
  /** Required for "other" income/expense entries; ignored for sale/purchase payments. */
  direction?: Direction;
  paymentDate: string;
  /** In the currency of the sale or order it pays. */
  amount: number;
  /** Other income / expense only (a payment of a sale or an order is in its currency). Default: the default currency. */
  currencyId?: number | null;
  /** Other income / expense only (a payment of a sale or an order has its rate). Default: the rate of the currency. */
  rate?: number | null;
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
  rate: number | null;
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

/** In the main currency (each payment at its own rate). */
export interface LedgerTotals {
  count: number;
  moneyIn: number;
  moneyOut: number;
  net: number;
}

export interface LedgerList extends Paged<LedgerItem> {
  totals: LedgerTotals;
}

/** Reports are in the main currency: every amount is converted at the rate of its record. */
export interface PeriodQuery {
  from: string;
  to: string;
  groupBy: GroupBy;
}

export interface CashflowSummary {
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
  rate: number | null;
}

export interface OpenBills {
  receivables: OpenBill[];
  payables: OpenBill[];
}

// ---------------------------------------------------------------- analysis
/**
 * How a service's material cost was found: the materials of each sale (normal services), or for a restaurant its
 * stock counts, its stock counts with an estimate for the sales after the last count, or its orders (no counts yet).
 */
export type CostMethod = 'usage' | 'purchases' | 'inventory' | 'estimate';

/** One count period of a restaurant: from one stock count to the next (electron/services/foodcost.ts). */
export interface FoodCostPeriod {
  /** The count at the start; null before the first count (the stock was empty before the first order). */
  start: { date: string; value: number } | null;
  end: { date: string; value: number };
  /** The first day of the period: the day after the start count (or the day of the first order). */
  firstDay: string;
  /** The food ordered for the restaurant in the period (up to and including the day of the end count). */
  orders: number;
  /** The food used: stock at the start + orders − stock at the end. */
  used: number;
  sales: number;
  /** The part of the food used and of the sales inside the report period: all of it unless the report cuts the period. */
  usedInReport: number;
  salesInReport: number;
  partial: boolean;
}

/** Sales of a report period that no count period covers yet: after the last count (or before the first). */
export interface FoodCostUncounted {
  side: 'after' | 'before';
  /** The last count ('after') or the first count ('before'). */
  countDate: string;
  sales: number;
  /** The food ordered in that time. After the last count it is not a cost yet: the next count shows how much was used. */
  orders: number;
  /**
   * The food cost % used for the estimate, measured on the nearest count periods (at least 4 weeks of them, when
   * there are) from `rateFrom` to `rateTo`; null when no count period has sales yet.
   */
  rate: number | null;
  rateFrom: string | null;
  rateTo: string | null;
  /** The estimated food cost of these sales (0 while no food cost % is known). */
  cost: number;
}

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

export interface AnalysisOverview {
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

export interface RestaurantAnalysis {
  service: { id: number; name: string };
  period: { from: string; to: string; groupBy: GroupBy; days: number };
  sales: number;
  salesCount: number;
  avgSale: number;
  activeDays: number;
  avgDailySales: number;
  /** The food ordered for the restaurant in the period. */
  purchases: number;
  costMethod: 'inventory' | 'estimate' | 'purchases';
  /** The count periods that touch the report period, oldest first. */
  countPeriods: FoodCostPeriod[];
  uncounted: FoodCostUncounted[];
  /** The food cost of the period. */
  cogs: number;
  foodCostPct: number | null;
  grossProfit: number;
  otherIncome: number;
  otherExpenses: number;
  netProfit: number;
  received: number;
  outstanding: number;
  byMethod: { method: PaymentMethod; amount: number }[];
  series: { key: string; label: string; sales: number; foodCost: number; purchases: number; costPct: number | null }[];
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
  /** The value of the stock in the main currency (each material at its price and the rate of the count). */
  value: number;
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
  /** The currency the material was bought in, and its rate on the day of the count. */
  currencyId: number;
  rate: number | null;
  /** The material's count before this one (null: counted for the first time), and the orders since then. */
  lastCountQty: number | null;
  lastCountDate: string | null;
  purchasedSince: number;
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
/** The figures of the home page, in the main currency. */
export interface DashboardMoney {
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
  money: DashboardMoney;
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
  textSize: TextSize;
}
