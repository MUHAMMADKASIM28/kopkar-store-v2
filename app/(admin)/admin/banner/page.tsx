"use client";
import { useEffect, useState, useCallback } from "react";
import { useToast } from "@/context/ToastContext";
import { createClient } from "@/lib/supabase/client";
import { Plus, Edit, Trash2, X, AlertTriangle, Image as ImageIcon, Loader2 } from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import { getSafeImageUrl } from "@/lib/utils";
import CustomSelect from "@/components/ui/CustomSelect";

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
  const supabase = createClient();
  const { showToast } = useToast();

  const [banners, setBanners] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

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

  const fetchProducts = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, is_active")
        .order("name", { ascending: true });

      if (error) throw error;
      setProducts(data || []);
    } catch (err) {
      console.error("Gagal load produk:", err);
    }
  }, [supabase]);

  const fetchBanners = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("banners")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setBanners(data || []);
    } catch (err: any) {
      showToast(err.message || "Gagal memuat banner", "error");
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    fetchBanners();
    fetchProducts();
  }, [fetchBanners, fetchProducts]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      showToast("Ukuran gambar maksimal 3 MB", "error");
      return;
    }

    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!imageFile && !formData.image_url) {
      return showToast("Pilih gambar banner terlebih dahulu.", "error");
    }

    setIsSaving(true);
    let uploadedFilePath: string | null = null;
    try {
      let finalLink = "/";

      if (targetType === "Katalog") {
        finalLink = "/katalog";
      } else if (targetType === "Beranda") {
        finalLink = "/";
      } else if (targetType === "Produk") {
        if (!selectedProductNameUI) {
          throw new Error("Pilih produk terlebih dahulu.");
        }
        const selectedProd = products.find((p) => p.name === selectedProductNameUI);
        if (!selectedProd) {
          throw new Error("Produk tidak ditemukan.");
        }
        finalLink = `/produk/${selectedProd.id}`;
      }

      let finalImageUrl = formData.image_url || "";

      if (imageFile) {
        const ext = (imageFile.name.split(".").pop() || "jpg").toLowerCase();
        const filePath = `banner_${Date.now()}_${Math.random()
          .toString(36)
          .substring(2, 7)}.${ext}`;

        const { error: uploadErr } = await supabase.storage
          .from("banners")
          .upload(filePath, imageFile, {
            cacheControl: "3600",
            upsert: false,
          });

        if (uploadErr) {
          throw new Error("Gagal upload gambar banner: " + uploadErr.message);
        }

        const { data: pubData } = supabase.storage
          .from("banners")
          .getPublicUrl(filePath);

        finalImageUrl = pubData.publicUrl;
        uploadedFilePath = filePath;
      }

      const payload = {
        title: String(formData.title || "").trim(),
        link: finalLink,
        image_url: finalImageUrl,
        is_active: selectedStatusUI === "Aktif",
      };

      if (formData.id) {
        const oldImagePath = imageFile
          ? getBannerStoragePath(formData.image_url)
          : null;

        const { error } = await supabase
          .from("banners")
          .update(payload)
          .eq("id", formData.id);

        if (error) throw error;

        let oldImageCleanupFailed = false;
        if (oldImagePath && oldImagePath !== uploadedFilePath) {
          const { data: otherBannerRefs, error: referenceError } = await supabase
            .from("banners")
            .select("id")
            .eq("image_url", formData.image_url)
            .neq("id", formData.id)
            .limit(1);

          if (referenceError) {
            console.error("Gagal memeriksa referensi gambar banner lama:", referenceError);
            oldImageCleanupFailed = true;
          } else if (!otherBannerRefs || otherBannerRefs.length === 0) {
            const { error: removeOldError } = await supabase.storage
              .from("banners")
              .remove([oldImagePath]);

            if (removeOldError) {
              console.error("Gagal menghapus gambar banner lama:", removeOldError);
              oldImageCleanupFailed = true;
            }
          }
        }

        showToast(
          oldImageCleanupFailed
            ? "Banner diperbarui, tetapi gambar lama belum berhasil dibersihkan."
            : "Banner berhasil diperbarui",
          oldImageCleanupFailed ? "error" : "success"
        );
      } else {
        const newId = `BNR-${Date.now()}`;
        const { error } = await supabase
          .from("banners")
          .insert([{ id: newId, ...payload }]);

        if (error) throw error;
        showToast("Banner berhasil disimpan", "success");
      }

      setIsModalOpen(false);
      setImageFile(null);
      await fetchBanners();
    } catch (err: any) {
      if (typeof uploadedFilePath !== "undefined" && uploadedFilePath) {
        const { error: cleanupError } = await supabase.storage
          .from("banners")
          .remove([uploadedFilePath]);
        if (cleanupError) {
          console.error("Gagal membersihkan gambar banner baru setelah penyimpanan gagal:", cleanupError);
        }
      }
      showToast(err.message || "Gagal menyimpan banner", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const imagePath = getBannerStoragePath(deleteTarget.image_url);
      const { error } = await supabase
        .from("banners")
        .delete()
        .eq("id", deleteTarget.id);

      if (error) throw error;

      if (imagePath) {
        const { data: otherBannerRefs, error: referenceError } = await supabase
          .from("banners")
          .select("id")
          .eq("image_url", deleteTarget.image_url)
          .limit(1);

        if (referenceError) {
          console.error("Gagal memeriksa referensi gambar banner:", referenceError);
          showToast("Data banner terhapus, tetapi gambar belum dapat diperiksa untuk dibersihkan.", "error");
        } else if (otherBannerRefs && otherBannerRefs.length > 0) {
          showToast("Banner dihapus. Gambar tetap disimpan karena masih digunakan banner lain.", "success");
        } else {
          const { error: removeImageError } = await supabase.storage
            .from("banners")
            .remove([imagePath]);

          if (removeImageError) {
            console.error("Gagal menghapus gambar banner dari Storage:", removeImageError);
            showToast("Data banner terhapus, tetapi gambar gagal dihapus dari Storage.", "error");
          } else {
            showToast("Banner dan gambarnya berhasil dihapus", "success");
          }
        }
      } else {
        showToast("Banner berhasil dihapus", "success");
      }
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
                disabled={isSaving}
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
                    accept="image/*"
                    onChange={handleImageChange}
                    className="hidden"
                  />
                </label>
                <p className="text-[11px] text-gray-500 mt-2">
                  Rekomendasi ukuran: 1200 x 400 piksel (16:9, maks. 3 MB)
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
                  disabled={isSaving}
                  className="flex-1 bg-gray-100 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-200 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 bg-[#0d631b] text-white font-bold py-3 rounded-xl hover:bg-green-800 disabled:opacity-50 flex justify-center items-center gap-2"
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