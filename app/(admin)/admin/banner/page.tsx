"use client";
import { useEffect, useState, useCallback } from "react";
import { useToast } from "@/context/ToastContext";
import { Plus, Edit, Trash2, X, AlertTriangle, Image as ImageIcon, Loader2 } from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import { getSafeImageUrl } from "@/lib/utils";
import { compressAdminImage } from "@/lib/compress-admin-image";
import CustomSelect from "@/components/ui/CustomSelect";
import { getAdminBanners, saveAdminBanner, deleteAdminBanner } from "@/app/actions/admin-banners";

const getBannerStoragePath = (imageUrl: string | null | undefined) => {
  if (!imageUrl) return null;

  const marker = "/storage/v1/object/public/banners/";
  const markerIndex = imageUrl.indexOf(marker);
  if (markerIndex === -1) return null;

  const encodedPath = imageUrl.slice(markerIndex + marker.length).split("?")[0];
  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
};

export default function AdminBanners() {
  const { showToast } = useToast();

  const [banners, setBanners] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);

  const [formData, setFormData] = useState<any>({
    id: "",
    title: "",
    link: "/",
    is_active: true,
    image_url: "",
  });

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [targetType, setTargetType] = useState<string>("Katalog");
  const [selectedProductNameUI, setSelectedProductNameUI] = useState<string>("");
  const [selectedStatusUI, setSelectedStatusUI] = useState<string>("Aktif");

  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchBanners = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getAdminBanners();
      if (!result.success) throw new Error(result.error || "Gagal memuat banner.");
      setBanners(result.banners || []);
      setProducts(result.products || []);
    } catch (err: any) {
      showToast(err.message || "Gagal memuat banner", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchBanners();
  }, [fetchBanners]);

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsCompressing(true);
    try {
      const compressed = await compressAdminImage(file, {
        maxDimension: 1920,
        maxOutputBytes: 2.5 * 1024 * 1024,
      });
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
      setImageFile(compressed);
      setPreviewUrl(URL.createObjectURL(compressed));
      showToast("Gambar banner berhasil dioptimalkan.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memproses gambar.", "error");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!imageFile && !formData.image_url) return showToast("Pilih gambar banner terlebih dahulu.", "error");
    setIsSaving(true);
    try {
      let finalLink = "/";
      if (targetType === "Katalog") finalLink = "/katalog";
      else if (targetType === "Produk") {
        if (!selectedProductNameUI) throw new Error("Pilih produk terlebih dahulu.");
        const selected = products.find((p) => p.name === selectedProductNameUI);
        if (!selected) throw new Error("Produk tidak ditemukan.");
        finalLink = `/produk/${selected.id}`;
      }
      const payload = new FormData();
      payload.set("id", String(formData.id || ""));
      payload.set("title", String(formData.title || "").trim());
      payload.set("link", finalLink);
      payload.set("is_active", String(selectedStatusUI === "Aktif"));
      payload.set("image_url", String(formData.image_url || ""));
      payload.set("old_image_url", String(formData.image_url || ""));
      if (imageFile) payload.set("image", imageFile);
      const result = await saveAdminBanner(payload);
      if (!result.success) throw new Error(result.error || "Gagal menyimpan banner.");
      if (!result.banner) throw new Error("Banner tersimpan, tetapi data tampilannya belum tersedia.");
      showToast(formData.id ? "Banner berhasil diperbarui." : "Banner berhasil disimpan.", "success");
      setBanners((current) =>
        formData.id
          ? current.map((banner) => banner.id === result.banner.id ? result.banner : banner)
          : [result.banner, ...current]
      );
      setIsModalOpen(false);
      setImageFile(null);
      setPreviewUrl("");
    } catch (err: any) {
      showToast(err.message || "Gagal menyimpan banner", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const result = await deleteAdminBanner(String(deleteTarget.id));
      if (!result.success) throw new Error(result.error || "Gagal menghapus banner.");
      showToast("Banner berhasil dihapus.", "success");
      setDeleteTarget(null);
      await fetchBanners();
    } catch (err: any) {
      showToast(err.message || "Gagal menghapus banner", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const openEdit = (b: any) => {
    setFormData({
      id: b.id,
      title: b.title || "",
      link: b.link || "/",
      is_active: Boolean(b.is_active),
      image_url: b.image_url || "",
    });
    setImageFile(null);
    setPreviewUrl(getSafeImageUrl(b.image_url));

    if (b.link && String(b.link).includes("/produk/")) {
      setTargetType("Produk");
      const pId = String(b.link).split("/produk/")[1];
      const existingProd = products.find((p) => String(p.id) === String(pId));
      setSelectedProductNameUI(existingProd ? existingProd.name : "");
    } else if (b.link === "/katalog") {
      setTargetType("Katalog");
      setSelectedProductNameUI("");
    } else {
      setTargetType("Beranda");
      setSelectedProductNameUI("");
    }

    setSelectedStatusUI(b.is_active ? "Aktif" : "Nonaktif");
    setIsModalOpen(true);
  };

  const openAdd = () => {
    setFormData({ id: "", title: "", link: "/", is_active: true, image_url: "" });
    setImageFile(null);
    setTargetType("Katalog");
    setSelectedProductNameUI("");
    setSelectedStatusUI("Aktif");
    setPreviewUrl("");
    setIsModalOpen(true);
  };

  const productNames = products.map((p) => p.name);

  const getDisplayLink = (linkStr: string) => {
    if (!linkStr) return "-";
    if (linkStr === "/katalog") return "Katalog";
    if (linkStr === "/") return "Beranda";
    if (linkStr.includes("/produk/")) {
      const pId = linkStr.split("/produk/")[1];
      const prod = products.find((p) => String(p.id) === String(pId));
      return prod ? prod.name : linkStr;
    }
    return linkStr;
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <ImageIcon className="text-blue-500" /> Kelola Banner Promo
          </h1>
          <p className="text-gray-500 text-sm mt-1">
            Atur gambar carousel yang tampil di halaman beranda customer.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d631b] hover:bg-green-800 text-white font-bold text-sm shadow-md transition-all w-fit"
        >
          <Plus size={18} /> Tambah Banner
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
                  <th className="p-4 font-bold w-32">Gambar</th>
                  <th className="p-4 font-bold">Judul Banner</th>
                  <th className="p-4 font-bold">Link Tujuan</th>
                  <th className="p-4 font-bold text-center">Status</th>
                  <th className="p-4 font-bold text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {banners.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-10 text-center text-gray-500">
                      Belum ada banner promo.
                    </td>
                  </tr>
                ) : (
                  banners.map((b) => {
                    const safeImg = getSafeImageUrl(b.image_url);
                    return (
                      <tr key={b.id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="p-4">
                          <div className="w-24 h-14 rounded-lg overflow-hidden bg-gray-100 border border-gray-200">
                            {safeImg ? (
                              <img
                                src={safeImg}
                                alt={b.title}
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-400">
                                <ImageIcon size={20} />
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="p-4 font-bold text-gray-800 text-sm">
                          {b.title || "-"}
                        </td>
                        <td className="p-4 text-sm text-gray-600 font-medium">
                          {getDisplayLink(b.link)}
                        </td>
                        <td className="p-4 text-center">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              b.is_active
                                ? "bg-green-100 text-green-700"
                                : "bg-red-100 text-red-700"
                            }`}
                          >
                            {b.is_active ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(b)}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg"
                              title="Edit Banner"
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(b)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                              title="Hapus Banner"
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
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl relative">
            <div className="p-5 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white z-10 rounded-t-3xl">
              <h3 className="font-bold text-lg text-gray-800">
                {formData.id ? "Edit Banner" : "Tambah Banner"}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving || isCompressing}
                className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="flex flex-col items-center justify-center mb-2">
                <label className="w-full aspect-video rounded-xl bg-gray-50 border-2 border-dashed border-gray-300 hover:border-green-500 hover:bg-green-50 transition-all cursor-pointer flex flex-col items-center justify-center overflow-hidden relative group">
                  {previewUrl ? (
                    <>
                      <img
                        src={previewUrl}
                        alt="Preview"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <span className="text-white font-bold text-sm">Ganti Gambar</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <ImageIcon
                        size={32}
                        className="text-gray-400 mb-2 group-hover:text-green-600"
                      />
                      <span className="text-sm font-bold text-gray-500 group-hover:text-green-700">
                        Upload Gambar Banner
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    disabled={isSaving || isCompressing}
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageChange}
                    className="hidden"
                  />
                </label>
                <p className="text-[11px] text-gray-500 mt-2">
                  Rekomendasi 1200 x 400 piksel. JPG/PNG/WebP, maks. 12 MB sebelum kompresi
                </p>
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">
                  Judul Banner
                </label>
                <input
                  required
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl"
                  placeholder="Contoh: Promo Akhir Tahun"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">
                  Target Halaman
                </label>
                <CustomSelect
                  value={targetType}
                  onChange={(val) => {
                    setTargetType(val);
                    if (val !== "Produk") setSelectedProductNameUI("");
                  }}
                  options={["Katalog", "Beranda", "Produk"]}
                />
              </div>

              {targetType === "Produk" && (
                <div className="animate-in fade-in slide-in-from-top-2">
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Pilih Produk
                  </label>
                  <CustomSelect
                    value={selectedProductNameUI}
                    onChange={(val) => setSelectedProductNameUI(val)}
                    options={productNames.length > 0 ? productNames : ["Memuat produk..."]}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Status</label>
                <CustomSelect
                  value={selectedStatusUI}
                  onChange={(val) => setSelectedStatusUI(val)}
                  options={["Aktif", "Nonaktif"]}
                />
              </div>

              <div className="pt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving || isCompressing}
                  className="flex-1 bg-gray-100 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-200 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isCompressing}
                  className="flex-1 bg-[#0d631b] text-white font-bold py-3 rounded-xl hover:bg-green-800 disabled:opacity-50 flex justify-center items-center gap-2"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="animate-spin" size={18} /> Menyimpan...
                    </>
                  ) : (
                    isCompressing ? "Memproses Gambar..." : "Simpan"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-sm p-6 text-center animate-in zoom-in-95">
            <AlertTriangle className="text-red-500 mx-auto mb-4" size={48} />
            <h3 className="text-xl font-bold text-gray-800 mb-2">Hapus Banner?</h3>
            <p className="text-gray-500 text-sm mb-6">
              Anda yakin ingin menghapus banner <b>{deleteTarget.title}</b>?
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="flex-1 bg-gray-100 font-bold py-3 rounded-xl disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex-1 bg-red-600 text-white font-bold py-3 rounded-xl flex justify-center items-center gap-2 disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="animate-spin" size={18} /> Menghapus...
                  </>
                ) : (
                  "Ya, Hapus"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}