"use client";

import { useEffect, useMemo, useState } from "react";
import { Cloud, CloudOff, Minus, Plus, Printer, Receipt, RefreshCw, Search, ShoppingCart, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase";
import { offlinePos, newClientId, receiptNumber, type OfflineCartItem, type OfflineProduct, type OfflineSale } from "@/lib/offline-pos";

const money = (pesewas: number) => `GH₵ ${(pesewas / 100).toFixed(2)}`;

type Membership = { business_id: string };

export default function PosPage() {
  const supabase = useMemo(() => createClient(), []);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [products, setProducts] = useState<OfflineProduct[]>([]);
  const [cart, setCart] = useState<OfflineCartItem[]>([]);
  const [search, setSearch] = useState("");
  const [payment, setPayment] = useState<OfflineSale["paymentMethod"]>("CASH");
  const [cashReceived, setCashReceived] = useState("");
  const [notice, setNotice] = useState("");
  const [online, setOnline] = useState(true);
  const [showProductForm, setShowProductForm] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [productForm, setProductForm] = useState({ name: "", price: "", sku: "", stock: "" });
  const [lastReceipt, setLastReceipt] = useState<OfflineSale | null>(null);

  async function loadProducts(id: string) {
    if (!offlinePos) return;
    const local = await offlinePos.products.where("businessId").equals(id).toArray();
    setProducts(local.sort((a, b) => a.name.localeCompare(b.name)));
    const savedSales = await offlinePos.sales.where("businessId").equals(id).toArray();
    setLastReceipt(savedSales.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null);
    if (!navigator.onLine || !supabase) return;
    const { data } = await supabase.from("pos_products").select("id,name,description,sku,barcode,unit_price_pesewas,stock_quantity,low_stock_threshold,is_service,updated_at").eq("business_id", id).eq("is_active", true).order("name").limit(500);
    if (data?.length) {
      const synced = data.map((row) => ({ id: row.id, businessId: id, name: row.name, description: row.description ?? undefined, sku: row.sku ?? undefined, barcode: row.barcode ?? undefined, unitPricePesewas: Number(row.unit_price_pesewas), stockQuantity: Number(row.stock_quantity), lowStockThreshold: Number(row.low_stock_threshold), isService: Boolean(row.is_service), updatedAt: row.updated_at }));
      await offlinePos.products.bulkPut(synced);
      setProducts(synced.sort((a, b) => a.name.localeCompare(b.name)));
    }
  }

  async function syncPending(id: string) {
    if (!offlinePos || !supabase || !navigator.onLine) return;
    setSyncing(true);
    const queued = await offlinePos.syncQueue.where("businessId").equals(id).and((item) => item.status === "PENDING" || item.status === "FAILED").toArray();
    for (const item of queued) {
      try {
        if (item.kind === "PRODUCT") {
          const product = item.payload as OfflineProduct;
          const result = await supabase.from("pos_products").upsert({ id: product.id, business_id: id, name: product.name, description: product.description ?? null, sku: product.sku ?? null, barcode: product.barcode ?? null, unit_price_pesewas: product.unitPricePesewas, stock_quantity: product.stockQuantity, low_stock_threshold: product.lowStockThreshold, is_service: product.isService, updated_at: product.updatedAt }, { onConflict: "id" });
          if (result.error) throw result.error;
        } else if (item.kind === "SALE") {
          const sale = item.payload as OfflineSale;
          const result = await supabase.rpc("pos_record_sale", { p_business_id: id, p_sale: sale });
          if (result.error) throw result.error;
        }
        await offlinePos.syncQueue.delete(item.id);
      } catch (error) {
        await offlinePos.syncQueue.update(item.id, { status: "FAILED", attempts: item.attempts + 1, lastError: error instanceof Error ? error.message : "Synchronization failed" });
      }
    }
    setSyncing(false);
  }

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    async function initialize() {
      if (!supabase || !offlinePos) return;
      const user = (await supabase.auth.getUser()).data.user;
      if (!user) return;
      const { data } = await supabase.from("business_members").select("business_id").eq("user_id", user.id).eq("status", "active").order("created_at", { ascending: true }).limit(1).maybeSingle();
      const membership = data as Membership | null;
      if (membership) { setBusinessId(membership.business_id); await loadProducts(membership.business_id); if (navigator.onLine) await syncPending(membership.business_id); }
    }
    void initialize();
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, [supabase]);

  const visibleProducts = products.filter((product) => `${product.name} ${product.sku ?? ""} ${product.barcode ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const subtotal = cart.reduce((sum, item) => sum + item.unitPricePesewas * item.quantity, 0);
  const total = subtotal;
  const received = Math.round(Number(cashReceived || 0) * 100);
  const change = payment === "CASH" ? Math.max(0, received - total) : 0;

  function addToCart(product: OfflineProduct) {
    setCart((current) => { const found = current.find((item) => item.id === product.id); return found ? current.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item) : [...current, { ...product, quantity: 1 }]; });
  }
  function adjust(id: string, delta: number) { setCart((current) => current.flatMap((item) => item.id === id ? (item.quantity + delta > 0 ? [{ ...item, quantity: item.quantity + delta }] : []) : [item])); }

  async function addProduct() {
    if (!offlinePos || !businessId) return;
    const price = Math.round(Number(productForm.price) * 100); const stock = Number(productForm.stock || 0);
    if (!productForm.name.trim() || !Number.isInteger(price) || price < 0 || !Number.isFinite(stock) || stock < 0) { setNotice("Enter a product name, valid price, and stock quantity."); return; }
    const product: OfflineProduct = { id: crypto.randomUUID(), businessId, name: productForm.name.trim(), sku: productForm.sku.trim() || undefined, unitPricePesewas: price, stockQuantity: stock, lowStockThreshold: 0, isService: false, updatedAt: new Date().toISOString() };
    await offlinePos.products.put(product); await offlinePos.syncQueue.put({ id: newClientId("sync"), businessId, kind: "PRODUCT", entityId: product.id, payload: product, status: "PENDING", attempts: 0, createdAt: new Date().toISOString() });
    setProducts((current) => [...current, product].sort((a, b) => a.name.localeCompare(b.name))); setProductForm({ name: "", price: "", sku: "", stock: "" }); setShowProductForm(false); setNotice("Product saved on this device and queued for synchronization.");
  }

  async function checkout() {
    if (!offlinePos || !businessId || !cart.length || (payment === "CASH" && received < total)) { setNotice("Add items and provide enough payment before checkout."); return; }
    const unavailable = cart.find((item) => !item.isService && item.quantity > item.stockQuantity);
    if (unavailable) { setNotice(`Insufficient stock for ${unavailable.name}.`); return; }
    const sale: OfflineSale = { id: crypto.randomUUID(), businessId, receiptNumber: receiptNumber(), items: cart, subtotalPesewas: subtotal, discountPesewas: 0, taxPesewas: 0, totalPesewas: total, paymentMethod: payment, paymentDetails: payment === "CASH" ? { cashReceivedPesewas: received, changePesewas: change } : {}, status: "PENDING_SYNC", createdAt: new Date().toISOString(), syncAttempts: 0 };
    await offlinePos.sales.put(sale); await offlinePos.syncQueue.put({ id: newClientId("sync"), businessId, kind: "SALE", entityId: sale.id, payload: sale, status: "PENDING", attempts: 0, createdAt: new Date().toISOString() });
    const updatedProducts = products.map((product) => { const item = cart.find((entry) => entry.id === product.id); return item && !product.isService ? { ...product, stockQuantity: product.stockQuantity - item.quantity } : product; });
    await offlinePos.products.bulkPut(updatedProducts); setProducts(updatedProducts); setCart([]); setCashReceived(""); setNotice(`${sale.receiptNumber} saved ${online ? "and queued for cloud sync" : "offline"}. Change: ${money(change)}`);
    setLastReceipt(sale);
  }

  return <div className="space-y-6"><header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="eyebrow">Point of sale</p><h1 className="page-title">Checkout</h1><p className="page-subtitle">Sell products and services even when the internet is unavailable.</p></div><div className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold ${online ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}>{online ? <Cloud size={15} /> : <CloudOff size={15} />}{online ? "Online · sync available" : "Offline · saved locally"}</div></header>
    {notice && <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800">{notice}</div>}
    <div className="grid gap-5 xl:grid-cols-[1.3fr_.7fr]"><section className="surface p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row"><label className="field relative flex-1"><span>Find product</span><Search size={16} className="pointer-events-none absolute left-4 top-[2.55rem] text-[var(--muted)]" /><input className="!pl-11" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, SKU or barcode" autoFocus /></label><button onClick={() => setShowProductForm((open) => !open)} className="secondary-button self-end"><Plus size={16} /> Add product</button></div>
      {showProductForm && <div className="mt-4 grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--canvas)] p-4 sm:grid-cols-4"><input className="rounded-xl border border-[var(--line)] px-3 py-2 text-sm" placeholder="Product name" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} /><input className="rounded-xl border border-[var(--line)] px-3 py-2 text-sm" placeholder="Price (GH₵)" inputMode="decimal" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} /><input className="rounded-xl border border-[var(--line)] px-3 py-2 text-sm" placeholder="SKU (optional)" value={productForm.sku} onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })} /><div className="flex gap-2"><input className="min-w-0 flex-1 rounded-xl border border-[var(--line)] px-3 py-2 text-sm" placeholder="Stock" inputMode="decimal" value={productForm.stock} onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })} /><button onClick={() => void addProduct()} className="primary-button px-3">Save</button></div></div>}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{visibleProducts.map((product) => <button key={product.id} onClick={() => addToCart(product)} className="rounded-xl border border-[var(--line)] p-3 text-left transition hover:-translate-y-0.5 hover:border-[var(--teal)]"><span className="block truncate font-bold text-[var(--teal-dark)]">{product.name}</span><span className="mt-2 block text-sm font-black">{money(product.unitPricePesewas)}</span><span className="mt-1 block text-xs text-[var(--muted)]">{product.isService ? "Service" : `${product.stockQuantity} in stock`}</span></button>)}{!visibleProducts.length && <p className="col-span-full py-10 text-center text-sm text-[var(--muted)]">No products yet. Add your first product above.</p>}</div></section>
      <section className="surface flex flex-col p-4 sm:p-5"><div className="flex items-center justify-between border-b border-[var(--line)] pb-4"><div className="flex items-center gap-2"><ShoppingCart size={18} className="text-[var(--teal)]" /><h2 className="section-title">Current sale</h2></div><span className="text-xs font-bold text-[var(--muted)]">{cart.reduce((sum, item) => sum + item.quantity, 0)} items</span></div><div className="min-h-48 flex-1 divide-y divide-[var(--line)]">{cart.map((item) => <div key={item.id} className="flex items-center gap-2 py-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.name}</p><p className="text-xs text-[var(--muted)]">{money(item.unitPricePesewas)} each</p></div><div className="flex items-center gap-1"><button aria-label={`Decrease ${item.name}`} onClick={() => adjust(item.id, -1)} className="rounded-lg border p-1"><Minus size={13} /></button><span className="w-5 text-center text-sm font-bold">{item.quantity}</span><button aria-label={`Increase ${item.name}`} onClick={() => adjust(item.id, 1)} className="rounded-lg border p-1"><Plus size={13} /></button></div><strong className="w-20 text-right text-sm">{money(item.unitPricePesewas * item.quantity)}</strong><button aria-label={`Remove ${item.name}`} onClick={() => setCart((current) => current.filter((entry) => entry.id !== item.id))} className="text-red-600"><Trash2 size={15} /></button></div>)}{!cart.length && <div className="grid h-48 place-items-center text-center text-sm text-[var(--muted)]"><div><ShoppingCart className="mx-auto mb-2 opacity-50" /><p>Add products to start a sale.</p></div></div>}</div><div className="mt-4 border-t border-[var(--line)] pt-4"><div className="flex justify-between text-sm"><span>Subtotal</span><strong>{money(subtotal)}</strong></div><div className="mt-2 flex justify-between text-lg font-black text-[var(--teal-dark)]"><span>Total</span><span>{money(total)}</span></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><select className="rounded-xl border border-[var(--line)] px-3 py-3 text-sm" value={payment} onChange={(e) => setPayment(e.target.value as OfflineSale["paymentMethod"])}><option value="CASH">Cash</option><option value="CARD">Card</option><option value="ELECTRONIC">Electronic payment</option><option value="SPLIT">Split payment</option></select>{payment === "CASH" ? <input className="rounded-xl border border-[var(--line)] px-3 py-3 text-sm" placeholder="Cash received (GH₵)" inputMode="decimal" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} /> : <div className="rounded-xl bg-[var(--canvas)] px-3 py-3 text-sm text-[var(--muted)]">Record payment details after checkout.</div>}</div>{payment === "CASH" && <p className="mt-2 text-right text-sm font-bold text-[var(--teal)]">Change: {money(change)}</p>}<button disabled={!cart.length} onClick={() => void checkout()} className="primary-button mt-4 w-full justify-center"><Receipt size={16} /> Complete sale</button><button onClick={() => businessId && void syncPending(businessId)} className="secondary-button mt-2 w-full justify-center"><RefreshCw size={15} className={syncing ? "animate-spin" : ""} /> {syncing ? "Synchronizing…" : "Synchronize pending sales"}</button></div></section></div>
    {lastReceipt && <section className="surface print-receipt mt-5 max-w-xl p-5 sm:p-7"><div className="flex items-start justify-between gap-4"><div><p className="eyebrow">POS receipt</p><h2 className="mt-1 text-xl font-black text-[var(--teal-dark)]">{lastReceipt.receiptNumber}</h2><p className="text-xs text-[var(--muted)]">{new Date(lastReceipt.createdAt).toLocaleString("en-GH")} · {lastReceipt.status === "PENDING_SYNC" ? "Pending synchronization" : "Synchronized"}</p></div><button className="primary-button shrink-0" onClick={() => window.print()}><Printer size={16} /> Print</button></div><div className="my-5 border-y border-dashed border-[var(--line)] py-4">{lastReceipt.items.map((item) => <div key={item.id} className="flex justify-between gap-4 py-1 text-sm"><span>{item.name} × {item.quantity}</span><strong>{money(item.unitPricePesewas * item.quantity)}</strong></div>)}</div><div className="space-y-1 text-sm"><div className="flex justify-between"><span>Subtotal</span><strong>{money(lastReceipt.subtotalPesewas)}</strong></div><div className="flex justify-between text-lg font-black text-[var(--teal-dark)]"><span>Total</span><strong>{money(lastReceipt.totalPesewas)}</strong></div><div className="flex justify-between text-xs text-[var(--muted)]"><span>Payment: {lastReceipt.paymentMethod}</span><span>{lastReceipt.paymentMethod === "CASH" ? `Change ${money(Number(lastReceipt.paymentDetails.changePesewas ?? 0))}` : "Paid"}</span></div></div></section>}
    </div>;
}
