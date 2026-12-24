import Dexie, { type Table } from "dexie";

export type OfflineProduct = {
  id: string;
  businessId: string;
  name: string;
  sku?: string;
  barcode?: string;
  description?: string;
  unitPricePesewas: number;
  stockQuantity: number;
  lowStockThreshold: number;
  isService: boolean;
  updatedAt: string;
};

export type OfflineCartItem = OfflineProduct & { quantity: number };

export type OfflineSale = {
  id: string;
  businessId: string;
  receiptNumber: string;
  items: OfflineCartItem[];
  subtotalPesewas: number;
  discountPesewas: number;
  taxPesewas: number;
  totalPesewas: number;
  paymentMethod: "CASH" | "CARD" | "ELECTRONIC" | "SPLIT";
  paymentDetails: Record<string, unknown>;
  status: "PENDING_SYNC" | "SYNCED" | "FAILED";
  createdAt: string;
  syncAttempts: number;
};

export type SyncQueueItem = {
  id: string;
  businessId: string;
  kind: "SALE" | "PRODUCT" | "CUSTOMER";
  entityId: string;
  payload: unknown;
  status: "PENDING" | "FAILED";
  attempts: number;
  lastError?: string;
  createdAt: string;
};

class OfflinePosDatabase extends Dexie {
  products!: Table<OfflineProduct, string>;
  sales!: Table<OfflineSale, string>;
  syncQueue!: Table<SyncQueueItem, string>;

  constructor() {
    super("offline-pos");
    this.version(1).stores({
      products: "id,businessId,name,sku,barcode,updatedAt",
      sales: "id,businessId,receiptNumber,status,createdAt",
      syncQueue: "id,businessId,kind,status,createdAt",
    });
  }
}

export const offlinePos = typeof window === "undefined" ? null : new OfflinePosDatabase();

export function newClientId(prefix: string) {
  return `${prefix}-${Date.now()}-${crypto.randomUUID()}`;
}

export function receiptNumber() {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `POS-${day}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}
