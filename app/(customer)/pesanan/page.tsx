"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import Link from "next/link";
import { ChevronLeft, X, AlertTriangle, Search, RefreshCw } from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import { getMyOrders, cancelOrder } from "@/app/actions/order";

function PesananContent() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState("Semua");
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedOrderDetail, setSelectedOrderDetail] = useState<any>(null);
  const [orderToCancel, setOrderToCancel] = useState<any>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const fetchOrders = useCallback(async (isSilent = false) => {
    if (!user?.id) {
      if (!isSilent) setLoading(false);
      return;
    }
    if (!isSilent) setLoading(true);

    try {
      const list = await getMyOrders(user.id);
      setOrders(list);
    } catch (err) {
      console.error("Gagal memuat pesanan saya:", err);
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [user?.id]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await fetchOrders(true);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrders(false);
  }, [fetchOrders]);

  // Refresh periodik menggantikan Supabase Realtime selama migrasi provider.
  useEffect(() => {
    if (!user?.id) return;
    const timer = window.setInterval(() => { void fetchOrders(true); }, 30000);
    return () => window.clearInterval(timer);
  }, [fetchOrders, user?.id]);

  const handleCancelOrder = async () => {
    if (!orderToCancel || isCancelling || !user?.id) return;
    setIsCancelling(true);
    try {
      const res = await cancelOrder(orderToCancel.order_no, user.id);
      if (res.error) throw new Error(res.error);

      showToast("Pesanan berhasil dibatalkan", "success");
      setOrderToCancel(null);
      await fetchOrders(true);
    } catch (err: any) {
      showToast("Gagal: " + (err?.message || "Error"), "error");
    } finally {
      setIsCancelling(false);
    }
  };

  if (!user) {
    return (
      <div className="py-20 text-center">
        <p className="mb-4 text-gray-600">Silakan login untuk melihat pesanan Anda.</p>
        <Link href="/login" className="bg-green-700 text-white px-6 py-2 rounded-xl font-bold hover:bg-green-800">Login</Link>
      </div>
    );
  }

  const filteredOrders = orders.filter((o) => {
    const items = o.order_items || [];
    const q = searchQuery.trim().toLowerCase();
    const matchSearch = !q || String(o.order_no || "").toLowerCase().includes(q) || items.some((item: any) => String(item.product_name || "").toLowerCase().includes(q));

    if (activeFilter === "Semua") return matchSearch;
    if (activeFilter === "Menunggu Bayar") return o.fulfillment_status !== "cancelled" && (o.payment_status === "unpaid" || o.payment_status === "pending_verification" || (o.payment_status === "cod_pending" && o.payment_method === "tunai")) && matchSearch;
    if (activeFilter === "Diproses") return (o.fulfillment_status === "pending" || o.fulfillment_status === "processing") && matchSearch;
    if (activeFilter === "Dikirim") return (o.fulfillment_status === "shipped" || o.fulfillment_status === "delivery") && matchSearch;
    if (activeFilter === "Selesai") return o.fulfillment_status === "completed" && matchSearch;
    if (activeFilter === "Dibatalkan") return o.fulfillment_status === "cancelled" && matchSearch;
    return matchSearch;
  });

  const getFilterCount = (filter: string) => orders.filter((o) => {
    if (filter === "Menunggu Bayar") return o.fulfillment_status !== "cancelled" && (o.payment_status === "unpaid" || o.payment_status === "pending_verification" || (o.payment_status === "cod_pending" && o.payment_method === "tunai"));
    if (filter === "Diproses") return o.fulfillment_status === "pending" || o.fulfillment_status === "processing";
    if (filter === "Dikirim") return o.fulfillment_status === "shipped" || o.fulfillment_status === "delivery";
    if (filter === "Selesai") return o.fulfillment_status === "completed";
    if (filter === "Dibatalkan") return o.fulfillment_status === "cancelled";
    return true;
  }).filter((o) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return String(o.order_no || "").toLowerCase().includes(q) ||
      (o.order_items || []).some((item: any) => String(item.product_name || "").toLowerCase().includes(q));
  }).length;

  const getMainStatusLabel = (order: any) => {
    if (order.fulfillment_status === "cancelled") return "Dibatalkan";
    if (order.payment_status === "unpaid" && (order.payment_method === "qris" || order.payment_method === "kopocket")) return "Menunggu Pembayaran";
    if (order.payment_status === "pending_verification") return "Verifikasi Pembayaran";
    
    switch (order.fulfillment_status) {
      case "pending": return "Menunggu Diproses";
      case "processing": return "Sedang Disiapkan";
      case "shipped": return "Dikirim";
      case "completed": return "Selesai";
      default: return order.fulfillment_status;
    }
  };

  const getMainStatusStyle = (order: any) => {
    if (order.fulfillment_status === "cancelled") return "bg-gray-200 text-gray-700";
    if (order.payment_status === "unpaid" && (order.payment_method === "qris" || order.payment_method === "kopocket")) return "bg-red-100 text-red-700";
    if (order.payment_status === "pending_verification") return "bg-blue-100 text-blue-700";
    
    switch (order.fulfillment_status) {
      case "pending": return "bg-orange-100 text-orange-700";
      case "processing": return "bg-blue-100 text-blue-700";
      case "shipped": return "bg-purple-100 text-purple-700";
      case "completed": return "bg-green-100 text-green-700";
      default: return "bg-gray-100 text-gray-700";
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 pt-2 pb-12 relative">
      <div className="mb-4 md:mb-6 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 tracking-tight">Pesanan Saya</h1>
          <p className="text-gray-500 text-sm mt-1">Pantau status pengiriman dan riwayat belanja Anda.</p>
        </div>
        <button type="button" onClick={handleManualRefresh} disabled={refreshing} className="shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold text-xs shadow-sm transition-all disabled:opacity-50" aria-label="Muat ulang pesanan">
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      <div className="bg-white p-4 md:p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-4 mb-6">
        <div className="relative w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input type="text" placeholder="Cari no. pesanan atau produk..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 border-none text-sm text-gray-800 placeholder:text-gray-400 focus:ring-2 focus:ring-green-500 outline-none transition-all" />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none border-t border-gray-100 pt-4">
          {["Semua", "Menunggu Bayar", "Diproses", "Dikirim", "Selesai", "Dibatalkan"].map((filter) => (
            <button key={filter} type="button" onClick={() => setActiveFilter(filter)} className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${activeFilter === filter ? "bg-[#0d631b] text-white shadow-md" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}>
              <span>{filter}</span>
              <span className={`min-w-5 h-5 px-1.5 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center ${activeFilter === filter ? "bg-white/20 text-white" : "bg-gray-100 text-gray-600"}`}>
                {getFilterCount(filter)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading && orders.length === 0 ? (
        <LoadingScreen />
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white p-16 rounded-xl shadow-sm text-center border border-gray-100">
          <p className="text-gray-500 font-medium">Tidak ada pesanan ditemukan.</p>
        </div>
      ) : (
        <div className="space-y-4 animate-in fade-in duration-300">
          {filteredOrders.map((order) => {
            const items = order.order_items || [];
            const totalItemQty = items.reduce((sum: number, item: any) => sum + (Number(item.qty) || 0), 0);
            const isPending = order.fulfillment_status === "pending";

            return (
              <div key={order.order_no} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-b border-gray-100 bg-gray-50/50">
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-gray-800 text-sm bg-gray-200/60 px-2 py-1 rounded">{order.order_no}</span>
                    <span className="text-xs text-gray-500">
                      {order.created_at ? new Date(order.created_at).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className={`px-3 py-1 rounded text-[11px] font-bold ${getMainStatusStyle(order)}`}>{getMainStatusLabel(order)}</span>
                  </div>
                </div>

                <div className="p-4 flex flex-col md:flex-row justify-between items-start gap-4">
                  <div className="flex-1 w-full">
                    <ul className="space-y-1.5 text-sm md:text-base font-bold text-gray-800">
                      {items.map((it: any, idx: number) => (
                        <li key={it.id || idx} className="flex justify-between items-start border-b border-gray-50 pb-1 last:border-0 last:pb-0">
                          <span>{it.product_name}</span>
                          <span className="text-gray-500 font-normal ml-4 whitespace-nowrap">{it.qty}x</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-gray-500 mt-3">
                      Tipe: <b>{order.fulfillment_type === "delivery" ? "Diantar ke Rumah" : "Ambil di Toko"}</b>
                      <span className="mx-2">•</span> Total {totalItemQty} barang
                    </p>
                  </div>

                  <div className="text-left md:text-right w-full md:w-auto mt-2 md:mt-0 pt-4 md:pt-0 border-t md:border-t-0 border-gray-100 shrink-0 md:min-w-[150px]">
                    <p className="text-xs text-gray-500">Total Tagihan</p>
                    <p className="text-lg font-bold text-green-700 leading-tight">Rp {Number(order.total || 0).toLocaleString("id-ID")}</p>
                    <p className={`text-[11px] font-bold mt-1 ${order.fulfillment_status === "cancelled" ? "text-gray-500" : order.payment_status === "paid" ? "text-green-600" : "text-red-500"}`}>
                      {order.fulfillment_status === "cancelled"
                        ? "DIBATALKAN"
                        : order.payment_method === "kredit"
                          ? "POTONG GAJI"
                          : order.payment_status === "paid"
                            ? "LUNAS"
                            : "BELUM BAYAR"}
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-between items-center flex-wrap gap-2">
                  <div className="flex gap-2 w-full sm:w-auto justify-end">
                    <button type="button" onClick={() => setSelectedOrderDetail(order)} className="px-4 py-2 rounded-lg text-xs font-bold text-gray-600 bg-white border border-gray-200 hover:bg-gray-100 transition-colors">Lihat Detail</button>
                    {isPending && (order.payment_status === "unpaid" || (order.payment_status === "cod_pending" && order.payment_method === "tunai")) && (
                      <button type="button" onClick={() => setOrderToCancel(order)} className="px-4 py-2 rounded-lg text-xs font-bold text-red-600 bg-white border border-red-200 hover:bg-red-50 transition-colors">Batalkan</button>
                    )}
                    {order.fulfillment_status !== "cancelled" && (
                      order.payment_status === "pending_verification" ||
                      (["unpaid", "rejected"].includes(order.payment_status) && (order.payment_method === "qris" || order.payment_method === "kopocket"))
                    ) && (
                      <Link href={`/pembayaran/${order.order_no}`} className="px-4 py-2 rounded-lg text-xs font-bold bg-green-700 text-white shadow-sm hover:bg-green-800 transition-colors flex items-center gap-1">{order.payment_status === "pending_verification" ? "Ganti Bukti" : order.payment_status === "rejected" ? "Upload Ulang" : "Bayar Sekarang"}</Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL DETAIL PESANAN (Sama seperti sebelumnya, tidak ada perubahan struktur UI) */}
      {selectedOrderDetail && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl relative">
            <div className="p-5 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white z-10">
              <h3 className="font-bold text-lg text-gray-800">Detail Pesanan</h3>
              <button type="button" onClick={() => setSelectedOrderDetail(null)} className="p-2 bg-gray-100 rounded-full hover:bg-gray-200"><X size={18} /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex justify-between items-center mb-4">
                <div>
                  <p className="text-gray-500 text-xs mb-1">Nomor Pesanan</p>
                  <p className="font-mono font-bold text-lg text-gray-800">{selectedOrderDetail.order_no}</p>
                </div>
                {selectedOrderDetail.fulfillment_status === "cancelled" ? (
                  <div className="border-2 border-gray-500 text-gray-600 font-black text-xl px-4 py-1.5 rounded-lg uppercase tracking-widest transform -rotate-12 opacity-80 bg-white shadow-sm">Dibatalkan</div>
                ) : selectedOrderDetail.payment_status === "paid" ? (
                  <div className="border-2 border-green-600 text-green-600 font-black text-xl px-4 py-1.5 rounded-lg uppercase tracking-widest transform -rotate-12 opacity-80 bg-white shadow-sm">Lunas</div>
                ) : (
                  <div className="border-2 border-red-500 text-red-500 font-black text-xl px-4 py-1.5 rounded-lg uppercase tracking-widest transform -rotate-12 opacity-80 bg-white shadow-sm">Belum Bayar</div>
                )}
              </div>
              {selectedOrderDetail.payment_proof_url && (
                <div>
                  <h4 className="font-bold text-gray-800 mb-2 border-b border-gray-100 pb-2">Bukti Pembayaran</h4>
                  <a href={selectedOrderDetail.payment_proof_url} target="_blank" rel="noopener noreferrer" className="block rounded-xl border border-gray-200 bg-gray-50 p-2 hover:bg-gray-100 transition-colors">
                    <img
                      src={selectedOrderDetail.payment_proof_url}
                      alt={`Bukti pembayaran ${selectedOrderDetail.order_no}`}
                      className="w-full max-h-80 object-contain rounded-lg"
                      referrerPolicy="no-referrer"
                    />
                    <span className="block text-center text-xs font-semibold text-green-700 mt-2">Lihat gambar ukuran penuh</span>
                  </a>
                </div>
              )}
              <div>
                <h4 className="font-bold text-gray-800 mb-2 border-b border-gray-100 pb-2">Daftar Produk</h4>
                <ul className="space-y-2">
                  {(selectedOrderDetail.order_items || []).map((it: any, idx: number) => (
                    <li key={it.id || idx} className="flex justify-between text-sm border-b border-gray-50 pb-2 last:border-0">
                      <div>
                        <p className="font-semibold">{it.product_name}</p>
                        <p className="text-xs text-gray-500">{it.qty} x Rp {Number(it.price || 0).toLocaleString("id-ID")}</p>
                        {Number(it.discount_amount || 0) > 0 && (
                          <p className="text-xs text-green-700">
                            {it.discount_name || "Promo"} • Hemat Rp {Number(it.discount_amount).toLocaleString("id-ID")}
                          </p>
                        )}
                      </div>
                      <span className="font-semibold">Rp {Math.max(0, Number(it.subtotal ?? (Number(it.price) || 0) * (Number(it.qty) || 1)) - Number(it.discount_amount || 0)).toLocaleString("id-ID")}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="border-t border-gray-100 pt-3 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>Rp {Number(selectedOrderDetail.subtotal || 0).toLocaleString("id-ID")}</span></div>
                {Number(selectedOrderDetail.discount_amount || 0) > 0 && (
                  <div className="flex justify-between text-green-700"><span>Diskon</span><span>- Rp {Number(selectedOrderDetail.discount_amount).toLocaleString("id-ID")}</span></div>
                )}
                <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                  <span className="font-bold text-gray-800">Total Tagihan</span>
                  <span className="text-2xl font-bold text-green-700">Rp {Number(selectedOrderDetail.total || 0).toLocaleString("id-ID")}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL BATAL (Sama seperti sebelumnya) */}
      {orderToCancel && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden relative p-6 text-center animate-in zoom-in-95 duration-200">
            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-5"><AlertTriangle className="text-red-500" size={40} /></div>
            <h3 className="text-xl font-bold text-gray-800 mb-2">Batalkan Pesanan?</h3>
            <p className="text-gray-500 text-sm mb-6 leading-relaxed">Apakah Anda yakin ingin membatalkan pesanan <b>{orderToCancel.order_no}</b>? Stok barang akan dikembalikan ke toko.</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setOrderToCancel(null)} className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-xl hover:bg-gray-200 transition-colors" disabled={isCancelling}>Kembali</button>
              <button type="button" onClick={handleCancelOrder} disabled={isCancelling} className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl transition-colors shadow-md disabled:opacity-50">{isCancelling ? "Memproses..." : "Ya, Batalkan"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PesananSaya() {
  return <Suspense fallback={<LoadingScreen />}><PesananContent /></Suspense>;
}