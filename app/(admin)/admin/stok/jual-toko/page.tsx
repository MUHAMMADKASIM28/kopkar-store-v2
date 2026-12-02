"use client";
import { useState, useEffect, useCallback } from "react";
import { useToast } from "@/context/ToastContext";
import { useRouter, usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/context/AuthContext";
import {
  ChevronLeft,
  Store,
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  Search,
  User,
  CreditCard,
  Banknote,
  QrCode,
  Smartphone,
  XCircle,
  ReceiptText,
} from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import { applyDiscountsToProducts } from "@/lib/discounts";

function getTodayLocalDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export default function JualTokoPage() {
  const supabase = createClient();
  const { user } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();

  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [saleItems, setSaleItems] = useState<any[]>([]);
  const [saleNote, setSaleNote] = useState("");
  const [transactionDate, setTransactionDate] = useState(getTodayLocalDate());

  const [paymentMethod, setPaymentMethod] = useState<"cash" | "qris" | "kopocket" | "credit">(
    "cash"
  );

  const [employeeName, setEmployeeName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [employeeSap, setEmployeeSap] = useState("");
  const [employeeNik, setEmployeeNik] = useState("");

  const resetState = useCallback(() => {
    setSaleItems([]);
    setSaleNote("");
    setTransactionDate(getTodayLocalDate());
    setPaymentMethod("cash");
    setEmployeeName("");
    setEmployeeId("");
    setEmployeeSap("");
    setEmployeeNik("");
    setSearchQuery("");
    setIsSubmitting(false);
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: prodData, error: prodErr }, { data: discData }] = await Promise.all([
        supabase.from("products").select("*").eq("is_active", true).order("name"),
        supabase.from("discounts").select("*").eq("is_active", true),
      ]);

      if (prodErr) throw prodErr;
      setProducts(applyDiscountsToProducts(prodData || [], discData || [], transactionDate));
    } catch (err: any) {
      console.error("Error fetchProducts jual-toko:", err);
      showToast("Gagal memuat produk: " + (err.message || "Error"), "error");
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast, transactionDate]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    resetState();
  }, [pathname, resetState]);

  const handleBack = () => {
    resetState();
    router.back();
  };

  const filteredProducts = products.filter(
    (p) =>
      p.is_active &&
      Number(p.stock) > 0 &&
      (String(p.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(p.brand || "").toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const handleAddSaleItem = (product: any) => {
    const existing = saleItems.find((i) => i.product_id === product.id);
    const originalPrice = Number(product.price) || 0;
    const finalPrice =
      product.discount_price !== undefined && Number(product.discount_price) < originalPrice
        ? Number(product.discount_price)
        : originalPrice;
    const discountPerUnit = Math.max(0, originalPrice - finalPrice);

    if (existing) {
      if (existing.qty >= product.stock) {
        return showToast(`Stok ${product.name} tidak cukup`, "error");
      }
      setSaleItems(
        saleItems.map((i) =>
          i.product_id === product.id ? { ...i, qty: i.qty + 1 } : i
        )
      );
    } else {
      setSaleItems([
        ...saleItems,
        {
          product_id: product.id,
          product_name: product.name,
          unit: product.unit,
          price: originalPrice,
          discount_price: finalPrice,
          discount_id: discountPerUnit > 0 ? product.discount_id || null : null,
          discount_name: discountPerUnit > 0 ? product.discount_name || null : null,
          qty: 1,
          maxStock: Number(product.stock),
        },
      ]);
    }
  };

  const updateQty = (id: string, delta: number) => {
    setSaleItems(
      saleItems.map((item) => {
        if (item.product_id === id) {
          const newQty = item.qty + delta;
          if (newQty > item.maxStock) {
            showToast("Maksimal stok tercapai", "error");
            return item;
          }
          if (newQty < 1) return item;
          return { ...item, qty: newQty };
        }
        return item;
      })
    );
  };

  const submitManualSale = async () => {
    if (isSubmitting) return;
    if (saleItems.length === 0) return showToast("Pilih minimal 1 barang", "error");
    if (paymentMethod === "credit" && (!employeeName.trim() || !employeeId.trim())) {
      return showToast("Nama dan No. Anggota / ID wajib diisi untuk kredit", "error");
    }

    setIsSubmitting(true);
    try {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const dateStamp = `${String(now.getFullYear()).slice(-2)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
      const randomCode = String(Math.floor(Math.random() * 1000000)).padStart(6, "0");
      const orderNo = `ORD-OFF-${dateStamp}-${randomCode}`;

      const isCredit = paymentMethod === "credit";
      const paymentStatus = isCredit ? "unpaid" : "paid";
      const customerName = isCredit ? employeeName.trim() : "Pelanggan Toko";
      const memberNoVal = isCredit ? employeeId.trim() : "-";
      const sapVal = isCredit ? employeeSap.trim() || "-" : "-";
      const nikVal = isCredit ? employeeNik.trim() || "-" : "-";
      const promos = Array.from(
        new Set(saleItems.map((i) => i.discount_name).filter(Boolean))
      ).join(", ");

      const rpcParams = {
        p_order_no: orderNo,
        p_user_email: "toko@offline.local",
        p_user_name: customerName,
        p_payment_method:
          paymentMethod === "cash"
            ? "tunai"
            : paymentMethod === "credit"
              ? "kredit"
              : paymentMethod,
        p_payment_status: paymentStatus,
        p_notes: saleNote.trim() || "-",
        p_member_no: memberNoVal,
        p_sap: sapVal,
        p_nik: nikVal,
        p_discount_note: promos,
        p_admin_email: user?.email || "admin",
        p_items: saleItems.map((i) => ({
          product_id: i.product_id,
          qty: Number(i.qty),
          price: Number(i.price),
        })),
        p_transaction_date: transactionDate,
      };

      const { error: rpcError } = await supabase.rpc(
        "record_manual_sale_atomic",
        rpcParams
      );

      if (rpcError) {
        const missingRpc =
          rpcError.code === "PGRST202" ||
          String(rpcError.message || "")
            .toLowerCase()
            .includes("record_manual_sale_atomic");

        if (!missingRpc) {
          throw rpcError;
        }

        const grandSubtotal = saleItems.reduce(
          (sum, i) => sum + Number(i.price) * Number(i.qty),
          0
        );
        const grandDiscount = saleItems.reduce(
          (sum, i) => sum + Math.max(0, Number(i.price) - Number(i.discount_price || i.price)) * Number(i.qty),
          0
        );
        const grandTotal = grandSubtotal - grandDiscount;

        const { error: orderErr } = await supabase.from("orders").insert([
          {
            order_no: orderNo,
            user_email: "toko@offline.local",
            user_name: customerName,
            fulfillment_type: "store",
            payment_method: rpcParams.p_payment_method,
            payment_status: paymentStatus,
            fulfillment_status: "completed",
            subtotal: grandSubtotal,
            discount_amount: grandDiscount,
            discount_id: Array.from(new Set(saleItems.map((i) => i.discount_id).filter(Boolean))).length === 1
              ? saleItems.find((i) => i.discount_id)?.discount_id || null
              : null,
            total: grandTotal,
            address: "Toko",
            notes: rpcParams.p_notes,
            member_no: memberNoVal,
            sap: sapVal,
            nik: nikVal,
          },
        ]);
        if (orderErr) throw orderErr;

        const orderItemsPayload = saleItems.map((i) => ({
          order_no: orderNo,
          product_id: i.product_id,
          product_name: i.product_name,
          unit: i.unit,
          price: Number(i.price),
          qty: Number(i.qty),
          subtotal: Number(i.price) * Number(i.qty),
          discount_id: i.discount_id || null,
          discount_name: i.discount_name || null,
          discount_amount: Math.max(0, Number(i.price) - Number(i.discount_price || i.price)) * Number(i.qty),
        }));

        const { error: itemsErr } = await supabase
          .from("order_items")
          .insert(orderItemsPayload);
        if (itemsErr) throw itemsErr;

        for (const item of saleItems) {
          const currentProd = products.find((p) => p.id === item.product_id);
          const stockBefore = Number(currentProd?.stock ?? item.maxStock ?? 0);
          const balanceAfter = Math.max(0, stockBefore - Number(item.qty));

          const { error: updProdErr } = await supabase
            .from("products")
            .update({ stock: balanceAfter, updated_at: new Date().toISOString() })
            .eq("id", item.product_id);
          if (updProdErr) throw updProdErr;

          await supabase.from("stock_movements").insert([
            {
              product_id: item.product_id,
              product_name: item.product_name,
              stock_before: stockBefore,
              type: "sale",
              qty_change: -Number(item.qty),
              balance_after: balanceAfter,
              note: `Penjualan Toko ${orderNo}`,
              user_email: user?.email || "admin",
            },
          ]);
        }
      }

      showToast(
        isCredit
          ? `Penjualan kredit toko dicatat.`
          : `Penjualan toko dicatat.`,
        "success"
      );
      resetState();
      await fetchProducts();
    } catch (err: any) {
      console.error("Gagal submitManualSale:", err);
      const msg =
        err?.message || err?.details || "Terjadi kesalahan saat menyimpan transaksi";
      showToast("Gagal menyimpan transaksi: " + msg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingScreen />
      </div>
    );
  }

  const subtotalTagihan = saleItems.reduce(
    (s, i) => s + Number(i.price) * Number(i.qty),
    0
  );
  const totalDiskon = saleItems.reduce(
    (s, i) => s + Math.max(0, Number(i.price) - Number(i.discount_price || i.price)) * Number(i.qty),
    0
  );
  const totalTagihan = subtotalTagihan - totalDiskon;

  return (
    <div className="min-h-screen lg:h-[calc(100vh-100px)] flex flex-col space-y-4 pb-20 lg:pb-2">
      <div className="flex items-center gap-4 shrink-0 px-2 pt-2">
        <button
          type="button"
          onClick={handleBack}
          className="p-2.5 bg-white border border-gray-200 rounded-xl hover:bg-gray-100 transition-colors shadow-sm"
        >
          <ChevronLeft size={20} className="text-gray-700" />
        </button>
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-800 flex items-center gap-2">
            <Store className="text-orange-500" /> Catat Penjualan Toko
          </h1>
          <p className="text-gray-500 text-xs md:text-sm">
            Pencatatan transaksi offline toko agar stok sinkron dengan katalog web.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
        {/* KATALOG PRODUK */}
        <div className="lg:col-span-5 bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col h-[500px] lg:h-auto min-h-0">
          <div className="p-4 border-b border-gray-100 bg-gray-50/50 shrink-0 rounded-t-2xl">
            <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
              <Store size={18} className="text-gray-500" /> Katalog Produk
            </h3>
            <div className="relative w-full">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                size={18}
              />
              <input
                type="text"
                placeholder="Cari nama atau merek produk..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-gray-200 text-sm focus:ring-2 focus:ring-orange-500 outline-none transition-all shadow-sm"
              />
            </div>
          </div>

          <div className="p-4 flex-1 overflow-y-auto bg-gray-50/30 rounded-b-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
              {filteredProducts.map((p) => {
                const hasDiscount = p.discount_price && p.discount_price < p.price;
                return (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-gray-200 bg-white hover:border-orange-400 hover:shadow-md transition-all flex flex-col justify-between group"
                  >
                    <div>
                      <p className="font-bold text-gray-800 text-sm line-clamp-2 leading-tight group-hover:text-orange-600 transition-colors">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-1">
                        Sisa: <span className="font-bold text-gray-700">{p.stock}</span>{" "}
                        {p.unit}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-gray-50 pt-2">
                      <div>
                        {hasDiscount ? (
                          <div className="flex flex-col">
                            <span className="text-gray-400 text-[10px] line-through">
                              Rp {Number(p.price).toLocaleString("id-ID")}
                            </span>
                            <p className="text-red-600 font-bold text-sm">
                              Rp {Number(p.discount_price).toLocaleString("id-ID")}
                            </p>
                          </div>
                        ) : (
                          <p className="text-green-700 font-bold text-sm">
                            Rp {Number(p.price).toLocaleString("id-ID")}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddSaleItem(p)}
                        className="bg-orange-100 text-orange-700 px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-orange-500 hover:text-white transition-colors flex items-center gap-1 shadow-sm"
                      >
                        <Plus size={14} /> Tambah
                      </button>
                    </div>
                  </div>
                );
              })}
              {filteredProducts.length === 0 && (
                <div className="col-span-full text-center py-10 text-gray-500 flex flex-col items-center">
                  <Search size={40} className="text-gray-300 mb-2" />
                  Produk tidak ditemukan atau stok habis.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* KERANJANG TOKO */}
        <div className="lg:col-span-4 flex flex-col bg-white rounded-2xl shadow-sm border border-gray-100 h-[400px] lg:h-auto min-h-0">
          <div className="p-4 border-b border-gray-100 bg-gray-50/50 shrink-0 rounded-t-2xl flex items-center justify-between">
            <h3 className="font-bold text-gray-800 flex items-center gap-2">
              <ShoppingCart size={18} className="text-gray-500" /> Keranjang Toko
            </h3>
            {saleItems.length > 0 && (
              <button
                type="button"
                onClick={() => setSaleItems([])}
                className="text-xs font-bold text-red-500 hover:text-red-700 flex items-center gap-1"
              >
                <XCircle size={14} /> Kosongkan
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-gray-50/30 rounded-b-2xl">
            {saleItems.length === 0 ? (
              <div className="text-center py-10 text-gray-400 border-2 border-dashed border-gray-200 rounded-xl bg-white h-full flex flex-col justify-center items-center">
                <ShoppingCart size={32} className="mx-auto mb-2 text-gray-300" />
                <p className="text-sm font-medium">Belum ada barang dipilih.</p>
              </div>
            ) : (
              saleItems.map((item, idx) => (
                <div
                  key={item.product_id}
                  className="flex flex-col bg-white p-3 rounded-xl border border-gray-200 shadow-sm animate-in fade-in gap-2"
                >
                  <div className="flex justify-between items-start">
                    <p className="text-sm font-bold text-gray-800 line-clamp-1 flex-1 pr-2">
                      {item.product_name}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSaleItems(saleItems.filter((_, i) => i !== idx))}
                      className="text-gray-400 hover:text-red-600 p-1 bg-gray-50 hover:bg-red-50 rounded-md transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="flex justify-between items-center mt-1">
                    <div className="text-[11px] text-gray-500">
                      {Number(item.discount_price) < Number(item.price) ? (
                        <>
                          <span className="line-through text-gray-400 mr-2">Rp {Number(item.price).toLocaleString("id-ID")}</span>
                          <span className="font-bold text-green-700">Rp {Number(item.discount_price).toLocaleString("id-ID")}</span>
                          <span className="block text-green-700 mt-0.5">{item.discount_name || "Promo"} • Hemat Rp {((Number(item.price) - Number(item.discount_price)) * Number(item.qty)).toLocaleString("id-ID")}</span>
                        </>
                      ) : (
                        <span>Rp {Number(item.price).toLocaleString("id-ID")}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => updateQty(item.product_id, -1)}
                          className="p-1.5 text-gray-500 hover:text-red-500 hover:bg-red-50 transition-colors"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="w-8 text-center text-sm font-bold text-gray-800">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.product_id, 1)}
                          className="p-1.5 text-gray-500 hover:text-green-600 hover:bg-green-50 transition-colors"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <span className="text-sm font-bold text-gray-800 min-w-[70px] text-right">
                        Rp {(Number(item.discount_price ?? item.price) * Number(item.qty)).toLocaleString("id-ID")}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* PEMBAYARAN */}
        <div className="lg:col-span-3 flex flex-col bg-white rounded-2xl shadow-sm border border-gray-100 h-auto lg:h-auto min-h-0">
          <div className="p-4 border-b border-gray-100 bg-gray-50/50 shrink-0 rounded-t-2xl">
            <h3 className="font-bold text-gray-800 flex items-center gap-2">
              <CreditCard size={18} className="text-gray-500" /> Pembayaran
            </h3>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50/30">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod("cash")}
                className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border font-bold text-[11px] transition-all ${
                  paymentMethod === "cash"
                    ? "bg-orange-50 border-orange-500 text-orange-700 shadow-sm"
                    : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <Banknote
                  size={20}
                  className={paymentMethod === "cash" ? "text-orange-600" : "text-gray-400"}
                />{" "}
                Tunai
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("qris")}
                className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border font-bold text-[11px] transition-all ${
                  paymentMethod === "qris"
                    ? "bg-orange-50 border-orange-500 text-orange-700 shadow-sm"
                    : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <QrCode
                  size={20}
                  className={paymentMethod === "qris" ? "text-orange-600" : "text-gray-400"}
                />{" "}
                QRIS
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("kopocket")}
                className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border font-bold text-[11px] transition-all ${
                  paymentMethod === "kopocket"
                    ? "bg-orange-50 border-orange-500 text-orange-700 shadow-sm"
                    : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <Smartphone
                  size={20}
                  className={
                    paymentMethod === "kopocket" ? "text-orange-600" : "text-gray-400"
                  }
                />{" "}
                Kopocket
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("credit")}
                className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border font-bold text-[11px] transition-all ${
                  paymentMethod === "credit"
                    ? "bg-orange-50 border-orange-500 text-orange-700 shadow-sm"
                    : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <CreditCard
                  size={20}
                  className={
                    paymentMethod === "credit" ? "text-orange-600" : "text-gray-400"
                  }
                />{" "}
                Kredit
              </button>
            </div>

            {paymentMethod === "credit" && (
              <div className="bg-orange-50 p-3 rounded-xl border border-orange-200 space-y-2 animate-in fade-in slide-in-from-top-2">
                <p className="text-[10px] font-bold text-orange-800 mb-1 uppercase tracking-wide">
                  Data Pemotongan Kredit
                </p>
                <div className="flex items-center gap-2 bg-white px-2.5 py-2 rounded-lg border border-orange-200">
                  <User size={14} className="text-gray-400 shrink-0" />
                  <input
                    type="text"
                    placeholder="Nama (Wajib)"
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    className="w-full text-xs outline-none bg-transparent"
                  />
                </div>
                <div className="flex items-center gap-2 bg-white px-2.5 py-2 rounded-lg border border-orange-200">
                  <CreditCard size={14} className="text-gray-400 shrink-0" />
                  <input
                    type="text"
                    placeholder="No. Anggota / ID (Wajib)"
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="w-full text-xs outline-none bg-transparent"
                  />
                </div>
                <div className="flex items-center gap-2 bg-white px-2.5 py-2 rounded-lg border border-orange-200">
                  <User size={14} className="text-gray-400 shrink-0" />
                  <input
                    type="text"
                    placeholder="Nomor SAP"
                    value={employeeSap}
                    onChange={(e) => setEmployeeSap(e.target.value)}
                    className="w-full text-xs outline-none bg-transparent"
                  />
                </div>
                <div className="flex items-center gap-2 bg-white px-2.5 py-2 rounded-lg border border-orange-200">
                  <CreditCard size={14} className="text-gray-400 shrink-0" />
                  <input
                    type="text"
                    placeholder="NIK"
                    value={employeeNik}
                    onChange={(e) => setEmployeeNik(e.target.value)}
                    className="w-full text-xs outline-none bg-transparent"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-gray-600 mb-1 block">
                Tanggal Transaksi
              </label>
              <input
                type="date"
                value={transactionDate}
                max={getTodayLocalDate()}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full text-xs p-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all mb-3"
              />
              <p className="text-[10px] text-gray-500 -mt-2 mb-3">Diskon dihitung sesuai tanggal transaksi, bukan tanggal pencatatan.</p>
              <label className="text-[11px] font-bold text-gray-600 mb-1 block">
                Catatan Transaksi
              </label>
              <input
                type="text"
                placeholder="Opsional..."
                value={saleNote}
                onChange={(e) => setSaleNote(e.target.value)}
                className="w-full text-xs p-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-orange-500 outline-none transition-all"
              />
            </div>
          </div>

          <div className="p-4 bg-white border-t border-gray-200 shrink-0 rounded-b-2xl shadow-[0_-4px_10px_-4px_rgba(0,0,0,0.05)]">
            <div className="space-y-1 mb-3 text-xs">
              <div className="flex justify-between text-gray-500"><span>Subtotal</span><span>Rp {subtotalTagihan.toLocaleString("id-ID")}</span></div>
              {totalDiskon > 0 && <div className="flex justify-between text-green-700"><span>Total Diskon</span><span>- Rp {totalDiskon.toLocaleString("id-ID")}</span></div>}
              <div className="flex justify-between items-center pt-2 border-t border-gray-100">
              <span className="text-gray-600 font-bold text-xs">Total Tagihan</span>
              <span className="text-2xl font-black text-orange-600">
                Rp {totalTagihan.toLocaleString("id-ID")}
              </span>
              </div>
            </div>

            <button
              type="button"
              onClick={submitManualSale}
              disabled={saleItems.length === 0 || isSubmitting}
              className="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-3.5 rounded-xl transition-all disabled:opacity-50 shadow-md active:scale-[0.98] flex justify-center items-center gap-2 text-sm"
            >
              {isSubmitting ? (
                <>
                  <span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4"></span>{" "}
                  Memproses...
                </>
              ) : (
                <>
                  <ReceiptText size={18} /> Simpan Transaksi
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}