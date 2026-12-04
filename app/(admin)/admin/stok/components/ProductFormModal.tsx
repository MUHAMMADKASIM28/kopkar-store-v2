"use client";
import { useState, useRef, useEffect } from "react";
import { useToast } from "@/context/ToastContext";
import { useAuth } from "@/context/AuthContext";
import { X, UploadCloud, Loader2 } from "lucide-react";
import { getSafeImageUrl } from "@/lib/utils";
import { adminSelect, adminMutate, adminStorageUpload, adminStorageRemove } from "@/app/actions/admin-data";
import CustomSelect from "@/components/ui/CustomSelect";

const getProductStoragePath = (imageUrl: string | null | undefined) => {
  if (!imageUrl) return null;
  const marker = "/storage/v1/object/public/products/";
  const index = imageUrl.indexOf(marker);
  if (index === -1) return null;
  const encodedPath = imageUrl.slice(index + marker.length).split("?")[0];
  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
};

const STATIC_CATEGORIES = ["Beras", "Air Galon", "Air Botol", "Air Gelas", "Telur"];

export default function ProductFormModal({
  initialData,
  onClose,
  onSuccess,
}: {
  initialData: any;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { showToast } = useToast();
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState<any>({
    ...initialData,
    price: Number(initialData?.price || 0),
    stock: Number(initialData?.stock || 0),
    is_active: initialData?.is_active ?? true,
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>(initialData?.image_url || "");

  useEffect(() => {
    setFormData({
      ...initialData,
      price: Number(initialData?.price || 0),
      stock: Number(initialData?.stock || 0),
      is_active: initialData?.is_active ?? true,
    });
    setImageFile(null);
    setPreviewUrl(initialData?.image_url || "");
  }, [initialData]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const categoryOptions = [...STATIC_CATEGORIES];
  if (formData.category && !categoryOptions.includes(formData.category)) {
    categoryOptions.push(formData.category);
  }

  const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.replace(/\D/g, "");
    const numericValue = rawValue ? parseInt(rawValue, 10) : 0;
    setFormData({ ...formData, price: numericValue });
  };

  const handleStockChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseInt(e.target.value, 10);
    const safeVal = isNaN(val) || val < 0 ? 0 : val;
    setFormData({ ...formData, stock: safeVal });
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      showToast("Ukuran gambar maksimal 3 MB", "error");
      return;
    }

    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }

    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    let uploadedFilePath: string | null = null;

    try {
      let finalImageUrl = formData.image_url || "";
      const adminEmail = user?.email || "admin";
      const newStock = Number(formData.stock || 0);
      const newPrice = Number(formData.price || 0);

      if (imageFile) {
        const fileExt = (imageFile.name.split(".").pop() || "jpg").toLowerCase();
        const fileName = `produk_${Date.now()}_${Math.random()
          .toString(36)
          .substring(2, 7)}.${fileExt}`;

        const uploaded = await adminStorageUpload("products", fileName, imageFile);
        if (!uploaded.success || !uploaded.publicUrl) throw new Error(uploaded.error || "Gagal upload gambar.");
        finalImageUrl = uploaded.publicUrl;
        uploadedFilePath = fileName;
      }

      const payload = {
        name: String(formData.name || "").trim(),
        brand: String(formData.brand || "").trim(),
        category: String(formData.category || "").trim(),
        unit: String(formData.unit || "").trim(),
        price: newPrice,
        stock: newStock,
        image_url: finalImageUrl,
        description: String(formData.description || ""),
        is_active: Boolean(formData.is_active),
        updated_at: new Date().toISOString(),
      };

      if (formData.id) {
        const oldStock = Number(initialData?.stock || 0);
        const { error } = await adminMutate("products", "update", {
          payload, filters: [{ column: "id", op: "eq", value: formData.id }],
        });

        if (error) throw error;

        let oldImageCleanupFailed = false;
        if (imageFile) {
          const oldImagePath = getProductStoragePath(initialData?.image_url);
          if (oldImagePath && oldImagePath !== uploadedFilePath) {
            const { data: otherProductRefs, error: referenceError } = await adminSelect("products", {
              columns: "id",
              filters: [
                { column: "image_url", op: "eq", value: initialData.image_url },
                { column: "id", op: "neq", value: formData.id },
              ],
              limit: 1,
            });

            if (referenceError) {
              console.error("Gagal memeriksa referensi gambar produk lama:", referenceError);
              oldImageCleanupFailed = true;
            } else if (!otherProductRefs || otherProductRefs.length === 0) {
              const { error: removeOldError } = await adminStorageRemove("products", [oldImagePath]);

              if (removeOldError) {
                console.error("Gagal menghapus gambar produk lama:", removeOldError);
                oldImageCleanupFailed = true;
              }
            }
          }
        }

        const diff = newStock - oldStock;
        if (diff !== 0) {
          const { error: movementError } = await adminMutate("stock_movements", "insert", {
            payload: [{
              product_id: formData.id,
              product_name: payload.name,
              stock_before: oldStock,
              type: diff > 0 ? "manual_in" : "manual_out",
              qty_change: diff,
              balance_after: newStock,
              note: "Koreksi/Restock Manual Admin",
              user_email: adminEmail,
            }],
          });
          if (movementError) throw new Error(movementError.message);
        }

        showToast(
          oldImageCleanupFailed
            ? "Produk diperbarui, tetapi gambar lama gagal dibersihkan."
            : "Produk berhasil diupdate",
          oldImageCleanupFailed ? "error" : "success"
        );
      } else {
        const newId = "P" + Math.random().toString(36).substring(2, 8).toUpperCase();
        const { error } = await adminMutate("products", "insert", {
          payload: [{ id: newId, ...payload }],
        });

        if (error) throw error;

        if (newStock > 0) {
          const { error: movementError } = await adminMutate("stock_movements", "insert", {
            payload: [{
              product_id: newId,
              product_name: payload.name,
              stock_before: 0,
              type: "manual_in",
              qty_change: newStock,
              balance_after: newStock,
              note: "Produk Baru Ditambahkan",
              user_email: adminEmail,
            }],
          });
          if (movementError) throw new Error(movementError.message);
        }

        showToast("Produk berhasil ditambahkan", "success");
      }

      onSuccess();
    } catch (err: any) {
      if (uploadedFilePath) {
        const { error: cleanupError } = await adminStorageRemove("products", [uploadedFilePath]);
        if (cleanupError) {
          console.error("Gagal membersihkan gambar produk baru setelah penyimpanan gagal:", cleanupError);
        }
      }
      showToast("Gagal: " + (err.message || "Terjadi kesalahan"), "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl relative">
        <div className="p-6 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white z-10 rounded-t-3xl">
          <h3 className="font-bold text-xl text-gray-800">
            {formData.id ? "Edit Produk" : "Tambah Produk Baru"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 transition-colors disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5">
          <div className="flex flex-col items-center justify-center mb-2">
            <div
              onClick={() => !loading && fileInputRef.current?.click()}
              className="w-32 h-32 rounded-2xl bg-gray-50 border-2 border-dashed border-gray-300 hover:border-green-500 hover:bg-green-50 transition-all cursor-pointer flex flex-col items-center justify-center overflow-hidden relative group"
            >
              {previewUrl ? (
                <>
                  <img
                    src={
                      previewUrl.startsWith("blob:")
                        ? previewUrl
                        : getSafeImageUrl(previewUrl)
                    }
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <UploadCloud className="text-white" size={24} />
                  </div>
                </>
              ) : (
                <>
                  <UploadCloud
                    size={24}
                    className="text-gray-400 mb-2 group-hover:text-green-600"
                  />
                  <span className="text-[10px] font-bold text-gray-500 group-hover:text-green-700">
                    Upload Gambar
                  </span>
                </>
              )}
            </div>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImageChange}
              accept="image/*"
              className="hidden"
            />
            <p className="text-[11px] text-gray-500 mt-2">
              Klik kotak di atas untuk memilih gambar (maks. 3 MB)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-sm font-bold text-gray-700 mb-1.5">
                Nama Produk
              </label>
              <input
                required
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
                placeholder="Contoh: Beras Premium"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Merek</label>
              <input
                required
                type="text"
                value={formData.brand}
                onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
                placeholder="Santap Lezat"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Kategori</label>
              <CustomSelect
                value={formData.category}
                onChange={(val) => setFormData({ ...formData, category: val })}
                options={categoryOptions}
                placeholder="Pilih Kategori"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Satuan</label>
              <input
                required
                type="text"
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
                placeholder="10 Kg (karung)"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">
                Harga (Rp)
              </label>
              <input
                required
                type="text"
                value={
                  Number(formData.price) === 0
                    ? ""
                    : Number(formData.price).toLocaleString("id-ID")
                }
                onChange={handlePriceChange}
                className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
                placeholder="10.000"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Stok</label>
              <input
                required
                type="number"
                min="0"
                value={formData.stock}
                onChange={handleStockChange}
                className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Status</label>
              <CustomSelect
                value={formData.is_active ? "Aktif" : "Nonaktif"}
                onChange={(val) => setFormData({ ...formData, is_active: val === "Aktif" })}
                options={["Aktif", "Nonaktif"]}
              />
            </div>

            <div className="col-span-2">
              <label className="block text-sm font-bold text-gray-700 mb-1.5">
                Deskripsi
              </label>
              <textarea
                rows={3}
                value={formData.description || ""}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
              />
            </div>
          </div>

          <div className="pt-4 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-xl hover:bg-gray-200 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-[#0d631b] text-white font-bold py-3.5 rounded-xl hover:bg-green-800 transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin" /> Menyimpan...
                </>
              ) : (
                "Simpan Produk"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}