"use client";
import { useEffect, useState, useCallback } from "react";
import { getAdminOrders, getAdminOrderItems, updateAdminOrderStatus, assertAdminSession } from "@/app/actions/admin-orders";
import { useToast } from "@/context/ToastContext";
import {
  Search,
  RefreshCw,
  Download,
  X,
  ShoppingBag,
  CheckCircle2,
  Clock,
  Truck,
  PackageCheck,
  XCircle,
} from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import { getSafeImageUrl } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";

function exportOrdersToCSV(rows: any[], filename: string) {
  if (!rows || rows.length === 0) return;
  const separator = ";";
  const headers = [
    { key: "order_no", label: "No. Pesanan" },
    { key: "tanggal", label: "Tanggal" },
    { key: "pelanggan", label: "Pelanggan" },
    { key: "no_anggota", label: "No. Anggota" },
    { key: "sap", label: "SAP" },
    { key: "nik", label: "NIK" },
    { key: "tipe_transaksi", label: "Tipe Transaksi" },
    { key: "metode_bayar", label: "Metode Bayar" },
    { key: "status_bayar", label: "Status Bayar" },
    { key: "status_pesanan", label: "Status Pesanan" },
    { key: "total_belanja", label: "Total Belanja (Rp)" },
    { key: "catatan", label: "Catatan" },
  ];
  const headerLine = headers.map((h) => `"${h.label}"`).join(separator);
  const dataLines = rows.map((row) =>
    headers.map((h) => {
      const raw = row[h.key] === null || row[h.key] === undefined ? "" : row[h.key];
      const clean = String(raw).replace(/"/g, '""');
      return `"${clean}"`;
    }).join(separator)
  );
  const csvContent = "\uFEFF" + ["sep=" + separator, headerLine, ...dataLines].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export default function AdminPesananPage() {
  const { showToast } = useToast();

  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [orderItems, setOrderItems] = useState<any[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [verifyOrder, setVerifyOrder] = useState<any>(null);
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  const fetchOrders = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        const result = await getAdminOrders();
        if (!result.success) throw new Error(result.error);
        setOrders(result.data || []);
      } catch (err: any) {
        console.error("Gagal memuat pesanan:", err);
        showToast("Gagal memuat pesanan: " + (err.message || "Error"), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    fetchOrders(false);
  }, [fetchOrders]);

  // Terima sinyal perubahan pesanan, lalu ambil ulang data melalui Server Action
  // agar pemeriksaan sesi admin tetap berjalan dan payload Realtime tidak membuka data.
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("orders:updates")
      .on("broadcast", { event: "orders_changed" }, () => {
        void fetchOrders(true);
      })
      .subscribe((status, err) => {
        console.info("[orders realtime][admin]", status);
        if (err) console.error("[orders realtime][admin]", err);
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchOrders]);

  const openOrderDetail = async (order: any) => {
    setSelectedOrder(order);
    setOrderItems([]);
    setLoadingDetail(true);
    try {
      const result = await getAdminOrderItems(order.order_no);
      if (!result.success) throw new Error(result.error);
      setOrderItems(result.data || []);
    } catch (err: any) {
      console.error("Gagal memuat detail item:", err);
      showToast("Gagal memuat detail item pesanan", "error");
    } finally {
      setLoadingDetail(false);
    }
  };

  const updateStatus = async (orderNo: string, field: string, status: string) => {
    if (updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const rpcArgs = field === "payment_status"
        ? { p_order_no: orderNo, p_fulfillment_status: null, p_payment_status: status }
        : { p_order_no: orderNo, p_fulfillment_status: status, p_payment_status: null };
      const result = await updateAdminOrderStatus(orderNo, rpcArgs.p_fulfillment_status, rpcArgs.p_payment_status);
      if (!result.success) throw new Error(result.error || "Perubahan status ditolak");

      showToast("Status berhasil diperbarui", "success");
      
      setOrders(prev => prev.map(o => o.order_no === orderNo ? { ...o, [field]: status } : o));
      if (selectedOrder && selectedOrder.order_no === orderNo) {
        setSelectedOrder((prev: any) => ({ ...prev, [field]: status }));
      }
      if (verifyOrder && verifyOrder.order_no === orderNo) {
        setVerifyOrder((prev: any) => ({ ...prev, [field]: status }));
        if (field === 'payment_status') setVerifyOrder(null);
      }
    } catch (err: any) {
      console.error("Gagal update status:", err);
      showToast("Gagal memperbarui status: " + (err.message || "Error"), "error");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCompleteOrder = async (orderNo: string, paymentMethod: string, paymentStatus: string) => {
    if (updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const result = await updateAdminOrderStatus(orderNo, "completed", paymentStatus === "paid" ? null : "paid");
      if (!result.success) throw new Error(result.error || "Pesanan tidak dapat diselesaikan");
      const payload = {
        fulfillment_status: result.data?.fulfillment_status || "completed",
        payment_status: result.data?.payment_status || "paid",
      };
      showToast("Pesanan diselesaikan!", "success");
      setOrders(prev => prev.map(o => o.order_no === orderNo ? { ...o, ...payload } : o));
      if (selectedOrder && selectedOrder.order_no === orderNo) {
        setSelectedOrder((prev: any) => ({ ...prev, ...payload }));
      }
    } catch (err: any) {
      showToast("Gagal: " + err.message, "error");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const isStoreOrder = (o: any) => o.fulfillment_type === "store" || String(o.order_no || "").startsWith("ORD-OFF");

  // STATISTIK & FILTER TAB
  const needConfirmCount = orders.filter(o => o.fulfillment_status === "pending" || o.payment_status === "pending_verification").length;
  const preparingCount = orders.filter(o => o.fulfillment_status === "processing").length;
  const deliveryCount = orders.filter(o => o.fulfillment_status === "shipped").length;
  const completedCount = orders.filter(o => o.fulfillment_status === "completed").length;
  const activeCount = orders.filter(o => o.fulfillment_status !== "completed" && o.fulfillment_status !== "cancelled").length;

  const filteredOrders = orders.filter((o) => {
    if (activeTab === "need_confirm") {
      if (o.fulfillment_status !== "pending" && o.payment_status !== "pending_verification") return false;
    } else if (activeTab === "preparing") {
      if (o.fulfillment_status !== "processing") return false;
    } else if (activeTab === "out_for_delivery") {
      if (o.fulfillment_status !== "shipped") return false;
    } else if (activeTab === "completed") {
      if (o.fulfillment_status !== "completed") return false;
    } else if (activeTab === "cancelled") {
      if (o.fulfillment_status !== "cancelled") return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchNo = String(o.order_no || "").toLowerCase().includes(q);
      const matchName = String(o.user_name || "").toLowerCase().includes(q);
      const matchMember = String(o.member_no || "").toLowerCase().includes(q);
      if (!matchNo && !matchName && !matchMember) return false;
    }

    if (startDate || endDate) {
      const createdTime = new Date(o.created_at).getTime();
      if (startDate && createdTime < new Date(`${startDate}T00:00:00`).getTime()) return false;
      if (endDate && createdTime > new Date(`${endDate}T23:59:59`).getTime()) return false;
    }
    return true;
  });

  const handleExportCSV = async () => {
    if (!filteredOrders || filteredOrders.length === 0) return showToast("Tidak ada data pesanan untuk diekspor", "info");
    const session = await assertAdminSession();
    if (!session.success) return showToast(session.error || "Sesi admin tidak valid. Silakan login kembali.", "error");
    const formattedRows = filteredOrders.map((o) => {
      const isCredit = String(o.payment_method || "").toLowerCase() === "kredit";
      return {
        order_no: o.order_no || "",
        tanggal: o.created_at ? new Date(o.created_at).toLocaleString("id-ID") : "",
        pelanggan: o.user_name || "Pelanggan Toko",
        no_anggota: o.member_no || "-",
        sap: o.sap || "-",
        nik: o.nik || "-",
        tipe_transaksi: isStoreOrder(o) ? "Toko" : "Online",
        metode_bayar: String(o.payment_method || "-").toUpperCase(),
        status_bayar: o.payment_status === "paid" ? "Lunas" : isCredit ? "Potong Gaji" : o.payment_status || "-",
        status_pesanan: o.fulfillment_status || "-",
        total_belanja: Number(o.total) || 0,
        catatan: o.notes || "-",
      };
    });
    exportOrdersToCSV(formattedRows, `Data_Pesanan_Kopkar_${new Date().toISOString().split("T")[0]}`);
    showToast("Data pesanan berhasil diekspor", "success");
  };

  const translateStatus = (status: string, orderType: string) => {
    switch (String(status).toLowerCase()) {
      case 'pending': return 'Menunggu';
      case 'processing': return 'Diproses'; 
      case 'shipped': return orderType === 'pickup' ? 'Siap Diambil' : 'Dikirim'; 
      case 'completed': return 'Selesai';
      case 'cancelled': return 'Dibatalkan';
      default: return status;
    }
  };

  const getStatusColor = (status: string) => {
    switch (String(status).toLowerCase()) {
      case 'pending': return 'bg-orange-100 text-orange-700';
      case 'processing': return 'bg-blue-100 text-blue-700';
      case 'shipped': return 'bg-purple-100 text-purple-700';
      case 'completed': return 'bg-green-100 text-green-700';
      case 'cancelled': return 'bg-red-100 text-red-700';
      default: return 'bg-gray-100 text-gray-700';
    }
  };

  if (loading && orders.length === 0) return <LoadingScreen />;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <ShoppingBag className="text-[#0d631b]" /> Pesanan Masuk
          </h1>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-[#0d631b] border border-emerald-200">
            {activeCount} Pesanan Aktif
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <button onClick={() => fetchOrders(true)} disabled={refreshing} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold text-sm shadow-sm transition-all disabled:opacity-50">
            <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
          <button onClick={handleExportCSV} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d631b] hover:bg-green-800 text-white font-bold text-sm shadow-sm transition-all">
            <Download size={16} /> Ekspor Data
          </button>
        </div>
      </div>
      <p className="text-sm text-gray-500 -mt-4">Monitoring antrean belanja, validasi pembayaran, & pemenuhan pesanan.</p>

      {/* FILTER & TABS */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input type="text" placeholder="Cari pesanan..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:ring-2 focus:ring-green-600 outline-none transition-all" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm outline-none" />
            <span className="text-xs text-gray-400 font-semibold">s/d</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm outline-none" />
            {(startDate || endDate || searchQuery) && (
              <button onClick={() => { setStartDate(""); setEndDate(""); setSearchQuery(""); }} className="px-3 py-2.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50">Reset</button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-100 mt-2">
          {[
            { id: "all", label: "Semua", count: orders.length },
            { id: "need_confirm", label: "Perlu Konfirmasi", count: needConfirmCount },
            { id: "preparing", label: "Diproses", count: preparingCount },
            { id: "out_for_delivery", label: "Dikirim / Siap", count: deliveryCount },
            { id: "completed", label: "Selesai", count: completedCount },
            { id: "cancelled", label: "Dibatalkan", count: orders.filter(o => o.fulfillment_status === "cancelled").length },
          ].map((tab) => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`px-4 py-2 mt-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${activeTab === tab.id ? "bg-[#0d631b] text-white shadow-sm" : "bg-gray-50 text-gray-600 hover:bg-gray-100"}`}>
              <span>{tab.label}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === tab.id ? "bg-white/20 text-white" : "bg-gray-200 text-gray-700"}`}>{tab.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* TABEL PESANAN */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/70 text-gray-500 text-[11px] uppercase tracking-wider border-b border-gray-100">
                <th className="p-4 font-bold">No. Pesanan</th>
                <th className="p-4 font-bold">Pelanggan</th>
                <th className="p-4 font-bold">Total Belanja</th>
                <th className="p-4 font-bold">Pengiriman</th>
                <th className="p-4 font-bold">Metode Bayar</th>
                <th className="p-4 font-bold">Status Bayar</th>
                <th className="p-4 font-bold">Status Pesanan</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.length === 0 ? (
                <tr><td colSpan={7} className="p-10 text-center text-gray-500 text-sm">Tidak ada data pesanan yang sesuai filter.</td></tr>
              ) : (
                filteredOrders.map((o) => {
                  const store = isStoreOrder(o);
                  const isBtnLoading = updatingStatus;
                  
                  return (
                    <tr key={o.order_no} className="border-b border-gray-50 hover:bg-gray-50/80 transition-colors">
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <button onClick={() => openOrderDetail(o)} className="font-bold text-[#0d631b] text-xs font-mono hover:underline">{o.order_no}</button>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${store ? "bg-orange-100 text-orange-700" : "bg-blue-100 text-blue-700"}`}>{store ? "TOKO" : "ONLINE"}</span>
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1">{o.created_at ? new Date(o.created_at).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-"}</p>
                      </td>
                      <td className="p-4">
                        <p className="text-sm font-bold text-gray-800">{o.user_name || "Pelanggan Toko"}</p>
                        {o.employee_id && <p className="text-[10px] font-bold text-blue-600 mt-0.5 bg-blue-50 inline-block px-1.5 py-0.5 rounded">ID: {o.employee_id}</p>}
                      </td>
                      <td className="p-4 text-sm font-bold text-gray-900">Rp {Number(o.total || 0).toLocaleString("id-ID")}</td>
                      <td className="p-4 text-xs text-gray-600 font-medium">{store ? "Transaksi Toko" : (o.fulfillment_type === "delivery" ? "Antar ke Alamat" : "Ambil di Toko")}</td>
                      <td className="p-4 text-xs font-bold text-gray-700 uppercase">{o.payment_method || "-"}</td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <span className={`inline-block px-2.5 py-1 rounded-lg text-[10px] font-bold ${o.payment_status === 'paid' ? 'bg-green-100 text-green-700' : o.payment_status === 'pending_verification' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>
                            {o.payment_method === 'kredit' ? (o.payment_status === 'paid' ? 'POTONG GAJI' : 'POTONG GAJI') : (o.payment_status === 'paid' ? 'LUNAS' : o.payment_status === 'pending_verification' ? 'VERIFIKASI' : 'BELUM BAYAR')}
                          </span>
                          {o.payment_status === 'pending_verification' && (
                            <button onClick={() => setVerifyOrder(o)} className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold shadow-sm active:scale-95">Cek Bukti</button>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <span className={`inline-block px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase ${getStatusColor(o.fulfillment_status)}`}>
                            {translateStatus(o.fulfillment_status, o.fulfillment_type)}
                          </span>
                          {o.fulfillment_status === 'pending' && (!['qris', 'kopocket'].includes(o.payment_method) || o.payment_status === 'paid') && (
                            <button onClick={() => updateStatus(o.order_no, 'fulfillment_status', 'processing')} disabled={isBtnLoading} className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-bold transition-colors shadow-sm disabled:opacity-50">Proses</button>
                          )}
                          {o.fulfillment_status === 'processing' && (
                            <button onClick={() => updateStatus(o.order_no, 'fulfillment_status', 'shipped')} disabled={isBtnLoading} className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-bold transition-colors shadow-sm disabled:opacity-50">
                              {o.fulfillment_type === 'pickup' ? 'Siap Diambil' : 'Kirim'}
                            </button>
                          )}
                          {o.fulfillment_status === 'shipped' && (
                            <button onClick={() => handleCompleteOrder(o.order_no, o.payment_method, o.payment_status)} disabled={isBtnLoading} className="px-2.5 py-1 rounded-lg bg-green-700 hover:bg-green-800 text-white text-[10px] font-bold transition-colors shadow-sm disabled:opacity-50">Selesai</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3.5 bg-gray-50/50 border-t border-gray-100 text-xs text-gray-500">Menampilkan <b>{filteredOrders.length}</b> dari <b>{orders.length}</b> pesanan</div>
      </div>

      {/* MODAL DETAIL PESANAN */}
      {selectedOrder && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-5 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10 rounded-t-3xl">
              <div>
                <h3 className="font-bold text-lg text-gray-800">Detail #{selectedOrder.order_no}</h3>
                <p className="text-xs text-gray-500">{selectedOrder.created_at ? new Date(selectedOrder.created_at).toLocaleString("id-ID") : "-"}</p>
              </div>
              <button onClick={() => setSelectedOrder(null)} className="p-2 bg-gray-100 rounded-full hover:bg-gray-200"><X size={18} /></button>
            </div>

            <div className="p-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50 p-4 rounded-2xl text-xs">
                <div><span className="text-gray-400 block mb-0.5">Pelanggan</span><span className="font-bold text-gray-800 text-sm">{selectedOrder.user_name || "Pelanggan Toko"}</span></div>
                <div><span className="text-gray-400 block mb-0.5">Metode Bayar</span><span className="font-bold text-gray-800 uppercase">{selectedOrder.payment_method} • {selectedOrder.fulfillment_status === 'cancelled' ? 'Dibatalkan' : selectedOrder.payment_status === 'paid' ? 'Lunas' : selectedOrder.payment_status === 'pending_verification' ? 'Verifikasi' : 'Belum Bayar'}</span></div>
                <div><span className="text-gray-400 block mb-0.5">No. Anggota</span><span className="font-bold text-gray-800">{selectedOrder.member_no || "-"}</span></div>
                <div><span className="text-gray-400 block mb-0.5">SAP / NIK</span><span className="font-bold text-gray-800">{selectedOrder.sap || "-"} / {selectedOrder.nik || "-"}</span></div>
                <div className="sm:col-span-2"><span className="text-gray-400 block mb-0.5">Catatan</span><span className="text-gray-700 font-medium">{selectedOrder.notes || "-"}</span></div>
              </div>

              {selectedOrder.payment_proof_url && (
                <div>
                  <p className="text-xs font-bold text-gray-700 mb-2">Bukti Pembayaran</p>
                  <img src={getSafeImageUrl(selectedOrder.payment_proof_url)} alt="Bukti" className="max-h-60 rounded-xl border border-gray-200 object-contain cursor-zoom-in hover:opacity-90" onClick={() => setZoomImage(getSafeImageUrl(selectedOrder.payment_proof_url))} referrerPolicy="no-referrer" />
                </div>
              )}

              <div>
                <h4 className="text-sm font-bold text-gray-800 mb-2.5">Daftar Item</h4>
                {loadingDetail ? <p className="text-xs text-gray-500 py-4">Memuat item...</p> : orderItems.length === 0 ? <p className="text-xs text-gray-400 py-4">Tidak ada rincian item.</p> : (
                  <div className="border border-gray-100 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 text-gray-500 border-b border-gray-100">
                        <tr><th className="p-3 font-bold">Produk</th><th className="p-3 font-bold text-center">Qty</th><th className="p-3 font-bold text-right">Harga</th><th className="p-3 font-bold text-right">Subtotal</th></tr>
                      </thead>
                      <tbody>
                        {orderItems.map((item, idx) => (
                          <tr key={item.id || idx} className="border-b border-gray-50 last:border-none">
                            <td className="p-3 font-bold text-gray-800">
                              {item.product_name}
                              {Number(item.discount_amount || 0) > 0 && (
                                <span className="block mt-1 text-[10px] font-medium text-green-700">{item.discount_name || "Promo"} • Hemat Rp {Number(item.discount_amount).toLocaleString("id-ID")}</span>
                              )}
                            </td>
                            <td className="p-3 text-center text-gray-600">{item.qty} {item.unit || ""}</td>
                            <td className="p-3 text-right text-gray-600">Rp {Number(item.price || 0).toLocaleString("id-ID")}</td>
                            <td className="p-3 text-right font-bold text-gray-900">Rp {Math.max(0, Number(item.subtotal || 0) - Number(item.discount_amount || 0)).toLocaleString("id-ID")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-gray-100 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>Rp {Number(selectedOrder.subtotal || 0).toLocaleString("id-ID")}</span></div>
                {Number(selectedOrder.discount_amount || 0) > 0 && (
                  <div className="flex justify-between text-green-700"><span>Total Diskon</span><span>- Rp {Number(selectedOrder.discount_amount).toLocaleString("id-ID")}</span></div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                  <span className="text-sm font-bold text-gray-600">Total Tagihan</span>
                  <span className="text-xl font-black text-[#0d631b]">Rp {Number(selectedOrder.total || 0).toLocaleString("id-ID")}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {selectedOrder.payment_status !== "paid" && selectedOrder.fulfillment_status !== "cancelled" && (
                  <button onClick={() => updateStatus(selectedOrder.order_no, 'payment_status', 'paid')} disabled={updatingStatus} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"><CheckCircle2 size={15} /> Tandai Lunas</button>
                )}
                {selectedOrder.fulfillment_status === "pending" && (!["qris", "kopocket"].includes(selectedOrder.payment_method) || selectedOrder.payment_status === "paid") && (
                  <button onClick={() => updateStatus(selectedOrder.order_no, 'fulfillment_status', 'processing')} disabled={updatingStatus} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold disabled:opacity-50"><Clock size={15} /> Proses Pesanan</button>
                )}
                {selectedOrder.fulfillment_status === "processing" && (
                  <button onClick={() => updateStatus(selectedOrder.order_no, 'fulfillment_status', 'shipped')} disabled={updatingStatus} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold disabled:opacity-50"><Truck size={15} /> Kirim / Siap Diambil</button>
                )}
                {selectedOrder.fulfillment_status === "shipped" && (
                  <button onClick={() => handleCompleteOrder(selectedOrder.order_no, selectedOrder.payment_method, selectedOrder.payment_status)} disabled={updatingStatus} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0d631b] hover:bg-green-800 text-white text-xs font-bold disabled:opacity-50"><PackageCheck size={15} /> Selesaikan Pesanan</button>
                )}
                {selectedOrder.fulfillment_status !== "cancelled" && selectedOrder.fulfillment_status !== "completed" && (
                  <button onClick={() => updateStatus(selectedOrder.order_no, 'fulfillment_status', 'cancelled')} disabled={updatingStatus} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold disabled:opacity-50"><XCircle size={15} /> Batalkan</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL VERIFIKASI BUKTI */}
      {verifyOrder && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-gray-100 flex justify-between items-center shrink-0">
              <h3 className="font-bold text-lg text-gray-800">Verifikasi Pembayaran</h3>
              <button onClick={() => setVerifyOrder(null)} className="p-2 bg-gray-100 rounded-full hover:bg-gray-200"><X size={18} /></button>
            </div>
            <div className="p-5 space-y-5 overflow-y-auto flex-1">
              <div className="text-center bg-gray-50 p-4 rounded-xl border border-gray-100">
                <p className="text-sm text-gray-500 mb-1">Total Tagihan</p>
                <p className="text-3xl font-bold text-green-700">Rp {Number(verifyOrder?.total || 0).toLocaleString("id-ID")}</p>
                <p className="text-xs text-gray-500 mt-2">Order No: <b>{verifyOrder?.order_no}</b></p>
              </div>
              {verifyOrder?.payment_proof_url ? (
                <div className="flex flex-col items-center">
                  <p className="text-sm font-bold text-gray-800 mb-2 text-center">Bukti Pembayaran: <span className="text-xs text-blue-500 font-normal">(Klik untuk memperbesar)</span></p>
                  <div className="w-full bg-gray-50 rounded-xl border border-gray-200 flex items-center justify-center overflow-hidden">
                    <img src={getSafeImageUrl(verifyOrder.payment_proof_url)} alt="Bukti" referrerPolicy="no-referrer" onClick={() => setZoomImage(getSafeImageUrl(verifyOrder.payment_proof_url))} className="w-full h-auto max-h-[50vh] object-contain cursor-zoom-in hover:opacity-90 transition-opacity" />
                  </div>
                </div>
              ) : (
                <div className="bg-orange-50 text-orange-600 p-4 rounded-xl text-center text-sm font-medium border border-orange-200">Pelanggan tidak mengunggah bukti pembayaran.</div>
              )}
            </div>
            <div className="p-5 border-t border-gray-100 flex flex-col sm:flex-row gap-3 shrink-0 bg-white">
              <button onClick={() => updateStatus(verifyOrder.order_no, 'payment_status', 'rejected')} disabled={updatingStatus} className="flex-1 bg-red-100 text-red-700 border border-red-200 font-bold py-3 rounded-xl hover:bg-red-200 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"><XCircle size={18} /> Tolak Bukti</button>
              <button onClick={() => updateStatus(verifyOrder.order_no, 'payment_status', 'paid')} disabled={updatingStatus} className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-md disabled:opacity-50"><CheckCircle2 size={18} /> Verifikasi Lunas</button>
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX ZOOM GAMBAR */}
      {zoomImage && (
        <div className="fixed inset-0 bg-black/90 z-[200] flex items-center justify-center p-4 cursor-zoom-out animate-in fade-in" onClick={() => setZoomImage(null)}>
          <button className="absolute top-6 right-6 text-white bg-white/10 hover:bg-white/20 p-2 rounded-full"><X size={24} /></button>
          <img src={zoomImage} alt="Zoomed Bukti" className="max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
        </div>
      )}
    </div>
  );
}