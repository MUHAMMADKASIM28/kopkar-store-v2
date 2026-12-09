"use client";
import { useState, useRef, useEffect } from "react";
import { useToast } from "@/context/ToastContext";
import { X, UploadCloud, Loader2 } from "lucide-react";
import { getSafeImageUrl } from "@/lib/utils";
import { saveAdminProduct } from "@/app/actions/admin-products";
import CustomSelect from "@/components/ui/CustomSelect";
import { compressAdminImage } from "@/lib/compress-admin-image";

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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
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

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsCompressing(true);
    try {
      const compressed = await compressAdminImage(file, {
        maxDimension: 1200,
        maxOutputBytes: 1.5 * 1024 * 1024,
      });
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
      setImageFile(compressed);
      setPreviewUrl(URL.createObjectURL(compressed));
      showToast("Gambar berhasil dioptimalkan.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memproses gambar.", "error");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      const payload = new FormData();
      payload.set("id", String(formData.id || ""));
      payload.set("name", String(formData.name || ""));
      payload.set("brand", String(formData.brand || ""));
      payload.set("category", String(formData.category || ""));
      payload.set("unit", String(formData.unit || ""));
      payload.set("price", String(Number(formData.price || 0)));
      payload.set("stock", String(Number(formData.stock || 0)));
      payload.set("description", String(formData.description || ""));
      payload.set("is_active", String(Boolean(formData.is_active)));
      payload.set("image_url", String(formData.image_url || ""));
      payload.set("old_image_url", String(initialData?.image_url || ""));
      if (imageFile) payload.set("image", imageFile);

      const result = await saveAdminProduct(payload);
      if (!result.success) throw new Error(result.error || "Gagal menyimpan produk.");
      showToast(formData.id ? "Produk berhasil diperbarui." : "Produk berhasil ditambahkan.", "success");
      onSuccess();
    } catch (err: any) {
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
            disabled={loading || isCompressing}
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
              disabled={loading || isCompressing}
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
            />
            <p className="text-[11px] text-gray-500 mt-2">
              Klik untuk memilih gambar (JPG/PNG/WebP, maks. 12 MB sebelum kompresi)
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
              disabled={loading || isCompressing}
              className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-xl hover:bg-gray-200 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || isCompressing}
              className="flex-1 bg-[#0d631b] text-white font-bold py-3.5 rounded-xl hover:bg-green-800 transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin" /> Menyimpan...
                </>
              ) : (
                isCompressing ? "Memproses Gambar..." : "Simpan Produk"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}