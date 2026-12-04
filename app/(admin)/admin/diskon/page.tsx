"use client";
import { useEffect, useState, useCallback } from "react";
import { useToast } from "@/context/ToastContext";
import { adminSelect, adminMutate } from "@/app/actions/admin-data";
import { Plus, Edit, Trash2, X, AlertTriangle, Tag, Loader2 } from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import CustomSelect from "@/components/ui/CustomSelect";

function parseProductIds(raw: unknown): string[] {
  if (!raw) return ["ALL"];
  if (Array.isArray(raw)) {
    const cleaned = raw.map((x) => String(x).trim()).filter(Boolean);
    return cleaned.includes("ALL") || cleaned.length === 0 ? ["ALL"] : cleaned;
  }
  const str = String(raw).trim();
  if (!str || str.toUpperCase() === "ALL") return ["ALL"];
  const parts = str
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : ["ALL"];
}


function getLocalDateString() {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

function getDiscountStatus(discount: any) {
  if (!discount.is_active) return "Nonaktif";
  const today = getLocalDateString();
  const startDate = discount.start_date ? String(discount.start_date).slice(0, 10) : null;
  const endDate = discount.end_date ? String(discount.end_date).slice(0, 10) : null;
  if (startDate && today < startDate) return "Belum Dimulai";
  if (endDate && today > endDate) return "Kedaluwarsa";
  return "Aktif";
}

export default function AdminDiscounts() {
  const { showToast } = useToast();

  const [discounts, setDiscounts] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState<any>({
    id: "",
    name: "",
    type: "percent",
    value: 0,
    product_ids: ["ALL"],
    start_date: "",
    end_date: "",
    is_active: true,
  });

  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const fetchProducts = useCallback(async () => {
    try {
      const { data, error } = await adminSelect("products", {
        columns: "id, name, price, is_active", orderBy: "name", ascending: true,
      });

      if (error) throw error;
      setProducts(data || []);
    } catch (err) {
      console.error("Gagal memuat produk untuk diskon:", err);
    }
  }, []);

  const fetchDiscounts = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await adminSelect("discounts", {
        columns: "*", orderBy: "created_at", ascending: false,
      });

      if (error) throw error;
      setDiscounts(data || []);
    } catch (err: any) {
      showToast(err.message || "Gagal memuat diskon", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchDiscounts();
    fetchProducts();
  }, [fetchDiscounts, fetchProducts]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (!Array.isArray(formData.product_ids) || formData.product_ids.length === 0) {
      return showToast(
        "Pilih minimal 1 target produk atau pilih Semua Produk",
        "error"
      );
    }

    const numericValue = Number(formData.value || 0);
    if (numericValue <= 0) {
      return showToast("Nilai diskon harus lebih dari 0", "error");
    }

    if (formData.type === "percent" && numericValue > 100) {
      return showToast("Diskon persen maksimal 100%", "error");
    }

    if (
      formData.start_date &&
      formData.end_date &&
      formData.start_date > formData.end_date
    ) {
      return showToast(
        "Tanggal mulai tidak boleh melebihi tanggal selesai",
        "error"
      );
    }

    setIsSaving(true);
    try {
      const appliesToAll = formData.product_ids.includes("ALL");
      const selectedProductIds = appliesToAll
        ? null
        : formData.product_ids.map((id: string) => String(id).trim()).filter(Boolean);

      if (!appliesToAll && (!selectedProductIds || selectedProductIds.length === 0)) {
        return showToast("Pilih minimal satu produk atau Semua Produk", "error");
      }

      const payload = {
        name: String(formData.name || "").trim(),
        type: formData.type === "fixed" ? "fixed" : "percent",
        value: numericValue,
        scope: appliesToAll ? "all" : "selected_products",
        product_ids: selectedProductIds,
        start_date: formData.start_date || null,
        end_date: formData.end_date || null,
        is_active: Boolean(formData.is_active),
      };

      if (formData.id) {
        const { error } = await adminMutate("discounts", "update", {
          payload, filters: [{ column: "id", op: "eq", value: formData.id }],
        });

        if (error) throw error;
        showToast("Diskon berhasil diperbarui", "success");
      } else {
        const newId = `DISC-${Date.now()}`;
        const { error } = await adminMutate("discounts", "insert", {
          payload: [{ id: newId, ...payload }],
        });

        if (error) throw error;
        showToast("Diskon berhasil disimpan", "success");
      }

      setIsModalOpen(false);
      await fetchDiscounts();
    } catch (err: any) {
      showToast(err.message || "Gagal menyimpan diskon", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      // Preserve promotions referenced by historical order snapshots.
      const [{ data: usedItems, error: itemCheckError }, { data: usedOrders, error: orderCheckError }] =
        await Promise.all([
          adminSelect("order_items", {
            columns: "order_no", filters: [{ column: "discount_id", op: "eq", value: deleteTarget.id }], limit: 1,
          }),
          adminSelect("orders", {
            columns: "order_no", filters: [{ column: "discount_id", op: "eq", value: deleteTarget.id }], limit: 1,
          }),
        ]);
      if (itemCheckError) throw itemCheckError;
      if (orderCheckError) throw orderCheckError;
      const hasHistory = (usedItems?.length || 0) > 0 || (usedOrders?.length || 0) > 0;
      if (hasHistory) {
        const { error } = await adminMutate("discounts", "update", {
          payload: { is_active: false },
          filters: [{ column: "id", op: "eq", value: deleteTarget.id }],
        });
        if (error) throw error;
        showToast("Promo sudah digunakan dalam transaksi. Promo dinonaktifkan agar riwayat transaksi tetap aman.", "success");
      } else {
        const { error } = await adminMutate("discounts", "delete", {
          filters: [{ column: "id", op: "eq", value: deleteTarget.id }],
        });
        if (error) throw error;
        showToast("Diskon berhasil dihapus", "success");
      }
      setDeleteTarget(null);
      await fetchDiscounts();
    } catch (err: any) {
      showToast(err.message || "Gagal menghapus atau menonaktifkan diskon", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const openEdit = (d: any) => {
    setFormData({
      id: d.id,
      name: d.name || "",
      type: d.type === "fixed" ? "fixed" : "percent",
      value: Number(d.value || 0),
      product_ids: parseProductIds(d.product_ids),
      start_date: d.start_date ? String(d.start_date).slice(0, 10) : "",
      end_date: d.end_date ? String(d.end_date).slice(0, 10) : "",
      is_active: Boolean(d.is_active),
    });
    setIsModalOpen(true);
  };

  const openAdd = () => {
    setFormData({
      id: "",
      name: "",
      type: "percent",
      value: 0,
        product_ids: ["ALL"],
      start_date: "",
      end_date: "",
      is_active: true,
    });
    setIsModalOpen(true);
  };

  const toggleProduct = (productId: string) => {
    setFormData((prev: any) => {
      let currentIds: string[] = Array.isArray(prev.product_ids)
        ? [...prev.product_ids]
        : [];

      if (productId === "ALL") {
        if (currentIds.includes("ALL")) {
          return { ...prev, product_ids: [] };
        }
        return { ...prev, product_ids: ["ALL"] };
      }

      if (currentIds.includes("ALL")) {
        currentIds = [productId];
      } else {
        const idx = currentIds.indexOf(productId);
        if (idx > -1) {
          currentIds.splice(idx, 1);
        } else {
          currentIds.push(productId);
        }
      }

      return { ...prev, product_ids: currentIds };
    });
  };

  const getProductNames = (idsRaw: unknown) => {
    const parsed = parseProductIds(idsRaw);
    if (parsed.includes("ALL")) return "Semua Produk";

    const names = parsed.map((id) => {
      const product = products.find((p) => String(p.id) === id);
      return product ? product.name : id;
    });

    if (names.length > 3) {
      return `${names.slice(0, 2).join(", ")} +${names.length - 2} lainnya`;
    }

    return names.join(", ");
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <Tag className="text-orange-500" /> Kelola Diskon & Promo
          </h1>
          <p className="text-gray-500 text-sm mt-1">
            Atur potongan harga produk untuk periode tertentu.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d631b] hover:bg-green-800 text-white font-bold text-sm shadow-md transition-all w-fit"
        >
          <Plus size={18} /> Tambah Diskon
        </button>
      </div>

      {loading ? (
        <LoadingScreen />
      ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden animate-in fade-in">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/50 text-gray-500 text-xs uppercase tracking-wider border-b border-gray-100">
                  <th className="p-4 font-bold">Nama Promo</th>
                  <th className="p-4 font-bold">Tipe</th>
                  <th className="p-4 font-bold">Nilai</th>
                  <th className="p-4 font-bold">Produk</th>
                  <th className="p-4 font-bold">Periode</th>
                  <th className="p-4 font-bold text-center">Status</th>
                  <th className="p-4 font-bold text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {discounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-gray-500">
                      Belum ada diskon.
                    </td>
                  </tr>
                ) : (
                  discounts.map((d) => (
                    <tr
                      key={d.id}
                      className="border-b border-gray-50 hover:bg-gray-50"
                    >
                      <td className="p-4 font-bold text-gray-800 text-sm">
                        {d.name}
                      </td>
                      <td className="p-4 text-sm uppercase">{d.type}</td>
                      <td className="p-4 text-sm font-bold text-green-700">
                        {d.type === "percent"
                          ? `${d.value}%`
                          : `Rp ${Number(d.value || 0).toLocaleString("id-ID")}`}
                      </td>
                      <td className="p-4 text-xs font-medium text-gray-700">
                        {getProductNames(d.product_ids)}
                      </td>
                      <td className="p-4 text-xs text-gray-600">
                        {d.start_date || "-"}{" "}
                        <span className="text-gray-400 mx-1">s/d</span>{" "}
                        {d.end_date || "-"}
                      </td>
                      <td className="p-4 text-center">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            getDiscountStatus(d) === "Aktif"
                              ? "bg-green-100 text-green-700"
                              : getDiscountStatus(d) === "Kedaluwarsa"
                                ? "bg-amber-100 text-amber-700"
                                : getDiscountStatus(d) === "Belum Dimulai"
                                  ? "bg-blue-100 text-blue-700"
                                  : "bg-red-100 text-red-700"
                          }`}
                        >
                          {getDiscountStatus(d)}
                        </span>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(d)}
                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg"
                            title="Edit Diskon"
                          >
                            <Edit size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(d)}
                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                            title="Hapus Diskon"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl relative">
            <div className="p-5 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white z-10 rounded-t-3xl">
              <h3 className="font-bold text-lg text-gray-800">
                {formData.id ? "Edit Diskon" : "Tambah Diskon"}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving}
                className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">
                  Nama Promo
                </label>
                <input
                  required
                  type="text"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl"
                  placeholder="Contoh: Promo Akhir Tahun"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Tipe Diskon
                  </label>
                  <CustomSelect
                    value={
                      formData.type === "percent" ? "Persen (%)" : "Nominal (Rp)"
                    }
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        type: val === "Persen (%)" ? "percent" : "fixed",
                      })
                    }
                    options={["Persen (%)", "Nominal (Rp)"]}
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Nilai Diskon
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    max={formData.type === "percent" ? 100 : undefined}
                    value={formData.value}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        value: Number(e.target.value),
                      })
                    }
                    className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">
                  Pilih Target Produk
                </label>
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-2 max-h-48 overflow-y-auto space-y-1">
                  <label className="flex items-center gap-2 p-2 hover:bg-gray-100 rounded cursor-pointer transition-colors border-b border-gray-200 mb-1">
                    <input
                      type="checkbox"
                      checked={formData.product_ids.includes("ALL")}
                      onChange={() => toggleProduct("ALL")}
                      className="w-4 h-4 accent-green-700 cursor-pointer"
                    />
                    <span className="font-bold text-sm text-gray-800">
                      Semua Produk (ALL)
                    </span>
                  </label>
                  {products.map((p) => (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 p-2 hover:bg-gray-100 rounded cursor-pointer transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={formData.product_ids.includes(p.id)}
                        onChange={() => toggleProduct(p.id)}
                        className="w-4 h-4 accent-green-700 cursor-pointer"
                      />
                      <span className="text-sm text-gray-700">{p.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Tanggal Mulai
                  </label>
                  <input
                    required
                    type="date"
                    value={formData.start_date}
                    onChange={(e) =>
                      setFormData({ ...formData, start_date: e.target.value })
                    }
                    className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Tanggal Selesai
                  </label>
                  <input
                    required
                    type="date"
                    value={formData.end_date}
                    onChange={(e) =>
                      setFormData({ ...formData, end_date: e.target.value })
                    }
                    className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">
                  Status
                </label>
                <CustomSelect
                  value={formData.is_active ? "Aktif" : "Nonaktif"}
                  onChange={(val) =>
                    setFormData({ ...formData, is_active: val === "Aktif" })
                  }
                  options={["Aktif", "Nonaktif"]}
                />
              </div>

              <div className="pt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="flex-1 bg-gray-100 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-200 disabled:opacity-50 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 bg-[#0d631b] text-white font-bold py-3 rounded-xl hover:bg-green-800 disabled:opacity-50 flex justify-center items-center gap-2 transition-colors"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="animate-spin" size={18} /> Menyimpan...
                    </>
                  ) : (
                    "Simpan"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm p-6 text-center animate-in zoom-in-95">
            <AlertTriangle className="text-red-500 mx-auto mb-4" size={48} />
            <h3 className="text-xl font-bold text-gray-800 mb-2">Hapus / Nonaktifkan Diskon?</h3>
            <p className="text-gray-500 text-sm mb-6">
              Jika promo <b>{deleteTarget.name}</b> sudah pernah digunakan pada transaksi, promo akan dinonaktifkan agar riwayat transaksi tetap aman. Jika belum pernah digunakan, promo akan dihapus permanen.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="flex-1 bg-gray-100 font-bold py-3 rounded-xl disabled:opacity-50 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex-1 bg-red-600 text-white font-bold py-3 rounded-xl flex justify-center items-center gap-2 disabled:opacity-50 transition-colors"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="animate-spin" size={18} /> Memproses...
                  </>
                ) : (
                  "Lanjutkan"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}