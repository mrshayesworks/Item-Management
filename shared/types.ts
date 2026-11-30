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
  currencySymbol: string;
  currencyPosition: 'before' | 'after';
  currencyDecimals: number;
  textSize: 'normal' | 'large' | 'xlarge';
  onboarded: boolean;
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

export interface ContactStats {
  salesCount: number;
  salesTotal: number;
  received: number;
  receivable: number;
  purchasesCount: number;
  purchasesTotal: number;
  paid: number;
  payable: number;
  otherIn: number;
  otherOut: number;
  lastActivity: string | null;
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
  priceDate: string | null;
  previousPrice: number | null;
  purchasedQty: number;
  usedQty: number;
  stockQty: number;
  lastCountDate: string | null;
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
  defaultSupplierId: number | null;
  defaultServiceId: number | null;
}

export interface MaterialPrice {
  id: number;
  materialId: number;
  effectiveDate: string;
  unitCost: number;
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
  note?: string | null;
}

// ---------------------------------------------------------------- purchases (material orders)
export interface PurchaseInput {
  materialId: number;
  supplierId?: number | null;
  serviceId?: number | null;
  orderDate: string;
  quantity: number;
  unitCost: number;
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
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceListItem extends Service {
  salesCount: number;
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
  unit: string | null;
  isActive: boolean;
}

export interface ServiceMaterial {
  materialId: number;
  materialName: string;
  unit: string;
  quantity: number;
  currentPrice: number | null;
}

export interface ServiceDetail extends ServiceListItem {
  materials: ServiceMaterial[];
}

// ---------------------------------------------------------------- sales (service records)
export interface SaleMaterialInput {
  materialId: number;
  quantity: number;
  unitCost: number;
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
  materialCost: number;
  profit: number;
  paid: number;
  balance: number;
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
}

export interface SaleDetail extends SaleListItem {
  materials: SaleMaterialLine[];
  payments: Payment[];
}

export interface SaleDescriptionHint {
  description: string;
  unitPrice: number;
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
}

export interface PaymentInput {
  /** Required for "other" income/expense entries; ignored for sale/purchase payments. */
  direction?: Direction;
  paymentDate: string;
  amount: number;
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
  count: number;
  moneyIn: number;
  moneyOut: number;
  net: number;
}

export interface LedgerList extends Paged<LedgerItem> {
  totals: LedgerTotals;
}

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
  totalValue: number;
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
export interface DashboardSummary {
  today: string;
  month: {
    from: string;
    to: string;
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
  overdueCount: number;
  series: { key: string; label: string; revenue: number; purchased: number }[];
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
