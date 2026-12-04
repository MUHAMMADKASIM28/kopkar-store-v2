"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import { useToast } from "@/context/ToastContext";
import { adminSelect, adminMutate, adminStorageRemove } from "@/app/actions/admin-data";
import Link from "next/link";
import {
  Plus,
  Edit,
  Search,
  Download,
  Store,
  AlertTriangle,
  Wallet,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Boxes,
} from "lucide-react";
import ProductDetailModal from "./components/ProductDetailModal";
import ProductFormModal from "./components/ProductFormModal";
import { getSafeImageUrl } from "@/lib/utils";
import LoadingScreen from "@/components/LoadingScreen";

function exportProductsToExcelCSV(rows: any[], filename: string) {
  if (!rows || rows.length === 0) return;

  const separator = ";";
  const headers = [
    { key: "waktu_laporan", label: "Waktu Laporan" },
    { key: "id_produk", label: "ID Produk" },
    { key: "nama_produk", label: "Nama Produk" },
    { key: "merek", label: "Merek" },
    { key: "kategori", label: "Kategori" },
    { key: "harga", label: "Harga (Rp)" },
    { key: "stok", label: "Stok" },
    { key: "satuan", label: "Satuan" },
    { key: "status", label: "Status" },
  ];

  const headerLine = headers.map((h) => `"${h.label}"`).join(separator);

  const dataLines = rows.map((row) =>
    headers
      .map((h) => {
        const raw = row[h.key] === null || row[h.key] === undefined ? "" : row[h.key];
        const clean = String(raw).replace(/"/g, '""');
        return `"${clean}"`;
      })
      .join(separator)
  );

  const csvContent =
    "\uFEFF" + ["sep=" + separator, headerLine, ...dataLines].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function AdminProductsContent() {
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 20;

  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Semua");

  const [productStats, setProductStats] = useState({
    total: 0,
    active: 0,
    inactive: 0,
    lowStock: 0,
    totalValue: 0,
  });

  const { showToast } = useToast();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<any>(null);
  const [formData, setFormData] = useState<any>({
    id: "",
    name: "",
    brand: "",
    category: "",
    unit: "",
    price: 0,
    stock: 0,
    image_url: "",
    description: "",
    is_active: true,
  });

  const [productToDelete, setProductToDelete] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== searchQuery) {
        setSearchQuery(searchInput);
        setPage(1);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput, searchQuery]);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const filters = statusFilter !== "Semua"
        ? [{ column: "is_active", op: "eq" as const, value: statusFilter === "Aktif" }]
        : [];
      const from = (page - 1) * limit;
      const to = from + limit - 1;

      const { data, count, error } = await adminSelect("products", {
        columns: "*",
        filters,
        search: searchQuery ? { columns: ["name", "brand", "category"], value: searchQuery } : undefined,
        orderBy: "name",
        ascending: true,
        from,
        to,
        count: "exact",
      });
      if (error) throw error;

      setProducts(data || []);
      setTotal(count || 0);

      const { data: allStats, error: statsError } = await adminSelect("products", {
        columns: "is_active, stock, price",
      });

      if (statsError) throw statsError;

      if (allStats) {
        const activeCount = allStats.filter((p) => p.is_active).length;
        const inactiveCount = allStats.filter((p) => !p.is_active).length;
        const lowStockCount = allStats.filter((p) => Number(p.stock) <= 5).length;
        const valSum = allStats.reduce(
          (sum, p) => sum + (Number(p.price) || 0) * (Number(p.stock) || 0),
          0
        );

        setProductStats({
          total: allStats.length,
          active: activeCount,
          inactive: inactiveCount,
          lowStock: lowStockCount,
          totalValue: valSum,
        });
      }
    } catch (err: any) {
      showToast(err.message || "Gagal memuat produk", "error");
    } finally {
      setLoading(false);
    }
  }, [page, searchQuery, statusFilter, showToast]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const { data, error } = await adminSelect("products", {
        columns: "*", orderBy: "name", ascending: true,
      });
      if (error) throw error;

      if (!data || data.length === 0) {
        showToast("Tidak ada data untuk diekspor", "info");
        return;
      }

      const waktuLaporan = new Date().toLocaleString("id-ID");
      const formattedRows = data.map((p) => ({
        waktu_laporan: waktuLaporan,
        id_produk: p.id || "",
        nama_produk: p.name || "",
        merek: p.brand || "",
        kategori: p.category || "",
        harga: Number(p.price) || 0,
        stok: Number(p.stock) || 0,
        satuan: p.unit || "",
        status: p.is_active ? "Aktif" : "Nonaktif",
      }));

      const todayStr = new Date().toISOString().split("T")[0];
      exportProductsToExcelCSV(formattedRows, `Data_Produk_${todayStr}`);

      showToast("Data produk berhasil diekspor.", "success");
    } catch (err: any) {
      showToast("Gagal ekspor: " + err.message, "error");
    } finally {
      setIsExporting(false);
    }
  };

  const executeDelete = async () => {
    if (!productToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      const { count, error: countErr } = await adminSelect("order_items", {
        columns: "id",
        filters: [{ column: "product_id", op: "eq", value: productToDelete.id }],
        count: "exact",
        head: true,
      });

      if (countErr) throw countErr;

      if (count && count > 0) {
        const { error: updErr } = await adminMutate("products", "update", {
          payload: { is_active: false, updated_at: new Date().toISOString() },
          filters: [{ column: "id", op: "eq", value: productToDelete.id }],
        });
        if (updErr) throw updErr;
        showToast("Produk pernah dibeli, otomatis dinonaktifkan.", "success");
      } else {
        const imageUrl = productToDelete.image_url || "";
        const { error: delErr } = await adminMutate("products", "delete", {
          filters: [{ column: "id", op: "eq", value: productToDelete.id }],
        });
        if (delErr) throw delErr;

        let imageCleanupMessage = "Produk berhasil dihapus permanen.";
        const marker = "/storage/v1/object/public/products/";
        const markerIndex = imageUrl.indexOf(marker);
        if (markerIndex !== -1) {
          const encodedPath = imageUrl.slice(markerIndex + marker.length).split("?")[0];
          let imagePath = encodedPath;
          try {
            imagePath = decodeURIComponent(encodedPath);
          } catch {
            // Gunakan path asli jika URL encoding tidak valid.
          }

          const { data: otherProductRefs, error: referenceError } = await adminSelect("products", {
            columns: "id",
            filters: [{ column: "image_url", op: "eq", value: imageUrl }],
            limit: 1,
          });

          if (referenceError) {
            console.error("Gagal memeriksa referensi gambar produk:", referenceError);
            imageCleanupMessage = "Produk terhapus, tetapi gambar belum dapat diperiksa untuk dibersihkan.";
          } else if (otherProductRefs && otherProductRefs.length > 0) {
            imageCleanupMessage = "Produk dihapus. Gambar tetap disimpan karena masih digunakan produk lain.";
          } else {
            const { error: removeImageError } = await adminStorageRemove("products", [imagePath]);

            if (removeImageError) {
              console.error("Gagal menghapus gambar produk dari Storage:", removeImageError);
              imageCleanupMessage = "Produk terhapus, tetapi gambar gagal dihapus dari Storage.";
            }
          }
        }
        showToast(imageCleanupMessage, "success");
      }

      setProductToDelete(null);
      await fetchProducts();
    } catch (err: any) {
      showToast("Gagal: " + err.message, "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const openEditModal = (product: any) => {
    setFormData({
      ...product,
      image_url: product.image_url || "",
    });
    setDetailProduct(null);
    setIsModalOpen(true);
  };

  const openAddModal = () => {
    setFormData({
      id: "",
      name: "",
      brand: "",
      category: "",
      unit: "",
      price: 0,
      stock: 0,
      image_url: "",
      description: "",
      is_active: true,
    });
    setIsModalOpen(true);
  };

  const tabs = [
    { id: "Semua", label: "Semua Produk", count: productStats.total },
    { id: "Aktif", label: "Aktif", count: productStats.active },
    { id: "Nonaktif", label: "Nonaktif", count: productStats.inactive },
  ];

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-800">Produk</h1>
            <span className="px-2.5 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-bold">
              {productStats.total} Total
            </span>
          </div>
          <p className="text-gray-500 text-sm mt-1">
            Kelola katalog komoditas, varian kemasan, dan harga sembako koperasi
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-gray-700 border border-gray-200 hover:bg-gray-50 font-bold text-sm shadow-sm transition-colors disabled:opacity-50 w-full sm:w-auto"
          >
            <Download size={18} /> {isExporting ? "Mengekspor..." : "Ekspor Data"}
          </button>
          <Link
            href="/admin/stok/jual-toko"
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm shadow-md transition-all w-full sm:w-auto"
          >
            <Store size={18} /> Catat Jual Toko
          </Link>
          <button
            type="button"
            onClick={openAddModal}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d631b] hover:bg-green-800 text-white font-bold text-sm shadow-md transition-all w-full sm:w-auto"
          >
            <Plus size={18} /> Tambah Produk
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex justify-between items-center">
          <div>
            <p className="text-xs font-bold text-gray-500 mb-1">Katalog Aktif</p>
            <p className="text-xl font-bold text-gray-800">{productStats.active} Produk</p>
          </div>
          <div className="w-12 h-12 bg-green-50 rounded-xl flex items-center justify-center text-green-600">
            <Store size={24} />
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex justify-between items-center">
          <div>
            <p className="text-xs font-bold text-gray-500 mb-1">Stok Kritis</p>
            <p className="text-xl font-bold text-orange-500">
              {productStats.lowStock} Komoditas
            </p>
          </div>
          <div className="w-12 h-12 bg-orange-50 rounded-xl flex items-center justify-center text-orange-500">
            <AlertTriangle size={24} />
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex justify-between items-center">
          <div>
            <p className="text-xs font-bold text-gray-500 mb-1">Estimasi Nilai Stok</p>
            <p className="text-xl font-bold text-gray-800">
              Rp {(productStats.totalValue / 1000000).toFixed(1)} Jt
            </p>
          </div>
          <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center text-blue-500">
            <Wallet size={24} />
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex justify-between items-center">
          <div>
            <p className="text-xs font-bold text-gray-500 mb-1">Produk Nonaktif</p>
            <p className="text-xl font-bold text-gray-800">{productStats.inactive} Produk</p>
          </div>
          <div className="w-12 h-12 bg-purple-50 rounded-xl flex items-center justify-center text-purple-600">
            <Boxes size={24} />
          </div>
        </div>
      </div>

      <div className="bg-white p-4 md:p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col gap-4">
        <div className="relative flex-1">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            size={18}
          />
          <input
            type="text"
            placeholder="Cari nama produk, merek, kategori..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 border-none text-sm focus:ring-2 focus:ring-green-500 outline-none transition-all"
          />
        </div>
        <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none border-t border-gray-100 pt-4">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setPage(1);
              }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap transition-all duration-200 ${
                statusFilter === tab.id
                  ? "bg-[#0d631b] text-white shadow-md transform scale-[1.02]"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              }`}
            >
              {tab.label}
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] ${
                  statusFilter === tab.id
                    ? "bg-white/20 text-white"
                    : "bg-gray-200 text-gray-600"
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading && products.length === 0 ? (
        <LoadingScreen />
      ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden animate-in fade-in duration-300">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/50 text-gray-500 text-xs uppercase tracking-wider border-b border-gray-100">
                  <th className="p-4 font-bold">Gambar</th>
                  <th className="p-4 font-bold">Nama Produk</th>
                  <th className="p-4 font-bold">Kategori</th>
                  <th className="p-4 font-bold">Harga</th>
                  <th className="p-4 font-bold text-center">Stok</th>
                  <th className="p-4 font-bold">Satuan</th>
                  <th className="p-4 font-bold text-center">Status</th>
                  <th className="p-4 font-bold text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-10 text-center text-gray-500">
                      Produk tidak ditemukan.
                    </td>
                  </tr>
                ) : (
                  products.map((p: any) => {
                    const safeImg = getSafeImageUrl(p.image_url);
                    return (
                      <tr
                        key={p.id}
                        className="border-b border-gray-50 hover:bg-gray-50 transition-colors group"
                      >
                        <td className="p-4">
                          <div
                            onClick={() => setDetailProduct(p)}
                            className="w-12 h-12 rounded-xl bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center border border-gray-200 cursor-pointer"
                          >
                            {safeImg ? (
                              <img
                                src={safeImg}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[10px] font-bold text-gray-400">No Img</span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <button
                            type="button"
                            onClick={() => setDetailProduct(p)}
                            className="font-bold text-gray-800 text-sm hover:text-green-700 hover:underline transition-colors text-left"
                          >
                            {p.name}
                          </button>
                          {p.brand && (
                            <p className="text-xs text-gray-400">{p.brand}</p>
                          )}
                        </td>
                        <td className="p-4">
                          <span className="px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 text-[11px] font-bold">
                            {p.category || "-"}
                          </span>
                        </td>
                        <td className="p-4 text-sm font-bold text-green-700">
                          Rp {Number(p.price || 0).toLocaleString("id-ID")}
                        </td>
                        <td
                          className={`p-4 text-sm font-bold text-center ${
                            Number(p.stock) <= 5 ? "text-red-500" : "text-gray-800"
                          }`}
                        >
                          {Number(p.stock || 0)}
                        </td>
                        <td className="p-4 text-xs font-medium text-gray-600">{p.unit}</td>
                        <td className="p-4 text-center">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              p.is_active
                                ? "bg-green-100 text-green-700"
                                : "bg-red-100 text-red-700"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                p.is_active ? "bg-green-500" : "bg-red-500"
                              }`}
                            ></span>
                            {p.is_active ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="Edit Produk"
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setProductToDelete(p)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="Hapus Produk"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="p-4 bg-gray-50/50 border-t border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-3">
            <span className="text-sm text-gray-500">
              Menampilkan <b>{products.length}</b> dari <b>{total}</b> produk
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || loading}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  <ChevronLeft size={16} /> Sebelumnya
                </button>
                <span className="px-3 py-2 text-sm font-bold text-gray-800 bg-white border border-gray-200 rounded-lg">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages || loading}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  Berikutnya <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {detailProduct && (
        <ProductDetailModal
          product={detailProduct}
          onClose={() => setDetailProduct(null)}
          onEdit={() => openEditModal(detailProduct)}
        />
      )}

      {isModalOpen && (
        <ProductFormModal
          initialData={formData}
          onClose={() => setIsModalOpen(false)}
          onSuccess={() => {
            setIsModalOpen(false);
            fetchProducts();
          }}
        />
      )}

      {productToDelete && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden relative p-6 text-center animate-in zoom-in-95 duration-200">
            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-5">
              <AlertTriangle className="text-red-500" size={40} />
            </div>
            <h3 className="text-xl font-bold text-gray-800 mb-2">Hapus Produk?</h3>
            <p className="text-gray-500 text-sm mb-6 leading-relaxed">
              Anda akan menghapus <b>{productToDelete.name}</b>.
              <br />
              Sistem akan otomatis menonaktifkannya jika produk pernah dibeli, atau menghapusnya
              permanen jika belum.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                disabled={isDeleting}
                className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-xl hover:bg-gray-200 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeDelete}
                disabled={isDeleting}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl transition-colors shadow-md disabled:opacity-50"
              >
                {isDeleting ? "Memproses..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminProducts() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <AdminProductsContent />
    </Suspense>
  );
}