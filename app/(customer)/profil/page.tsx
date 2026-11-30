"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useRouter } from "next/navigation";
import {
  User, MapPin, Plus, Trash2, Edit, X, ShieldCheck, LogOut, Calendar, Briefcase, IdCard, AlertTriangle,
} from "lucide-react";
import { getAddresses, saveAddress, deleteAddress } from "@/app/actions/address";
import LoadingScreen from "@/components/LoadingScreen";
import CustomSelect from "@/components/ui/CustomSelect";

function ProfilContent() {
  const { user, isLoading, logout } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<"info" | "alamat">("info");
  const [addresses, setAddresses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingAddress, setSavingAddress] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState<any>({
    id: "",
    label: "Rumah",
    receiver_name: "",
    phone: "",
    full_address: "",
    is_default: false,
  });

  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);

  const fetchAddresses = useCallback(async () => {
    if (!user?.id) {
      setAddresses([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const data = await getAddresses(user.id);
      setAddresses(data);
    } catch (err) {
      console.error("Gagal memuat alamat:", err);
      setAddresses([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchAddresses();
  }, [fetchAddresses]);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value;
    const numericValue = rawValue.replace(/\D/g, "");
    if (numericValue.length <= 15) {
      setFormData({ ...formData, phone: numericValue });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAddress || !user?.id) return;

    if (formData.phone.length < 10) {
      return showToast("Nomor HP minimal 10 digit angka.", "error");
    }

    setSavingAddress(true);
    try {
      const res = await saveAddress(user.id, formData);
      if (res.error) throw new Error(res.error);

      showToast(formData.id ? "Alamat berhasil diperbarui" : "Alamat berhasil ditambahkan", "success");
      setIsModalOpen(false);
      await fetchAddresses();
    } catch (err: any) {
      showToast(err.message || "Gagal menyimpan alamat", "error");
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Apakah Anda yakin ingin menghapus alamat ini?")) return;
    if (!user?.id) return;
    
    try {
      const res = await deleteAddress(user.id, id);
      if (res.error) throw new Error(res.error);
      
      showToast("Alamat berhasil dihapus", "success");
      await fetchAddresses();
    } catch (err: any) {
      showToast(err.message || "Gagal menghapus alamat", "error");
    }
  };

  const executeLogout = async () => {
    await logout();
    setIsLogoutModalOpen(false);
    router.push("/");
    router.refresh();
  };

  if (isLoading) {
    return <div className="min-h-[60vh] flex items-center justify-center"><LoadingScreen /></div>;
  }

  if (!user) {
    return (
      <div className="py-20 text-center">
        <p className="mb-4 text-gray-600">Silakan login untuk melihat profil Anda.</p>
        <button type="button" onClick={() => router.push("/login")} className="bg-green-700 text-white px-6 py-2 rounded-xl font-bold hover:bg-green-800 transition-colors">Login</button>
      </div>
    );
  }

  const displayName = user.name || "Pelanggan";

  return (
    <div className="max-w-4xl mx-auto px-4 pt-2 pb-12">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-800 tracking-tight">Profil Saya</h1>
        <p className="text-gray-500 text-sm mt-1">Kelola informasi akun dan alamat pengiriman Anda.</p>
      </div>

      <div className="flex flex-col md:flex-row bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden min-h-[500px]">
        <div className="w-full md:w-64 bg-gray-50/50 border-b md:border-b-0 md:border-r border-gray-100 p-4 shrink-0 flex md:flex-col gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("info")}
            className={`flex-1 md:flex-none flex items-center justify-center md:justify-start gap-3 px-4 py-3.5 rounded-xl font-bold transition-all ${
              activeTab === "info" ? "bg-white text-green-700 shadow-sm border border-gray-100" : "text-gray-500 hover:bg-gray-100"
            }`}
          >
            <User size={18} /> Informasi Akun
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("alamat")}
            className={`flex-1 md:flex-none flex items-center justify-center md:justify-start gap-3 px-4 py-3.5 rounded-xl font-bold transition-all ${
              activeTab === "alamat" ? "bg-white text-green-700 shadow-sm border border-gray-100" : "text-gray-500 hover:bg-gray-100"
            }`}
          >
            <MapPin size={18} /> Daftar Alamat
          </button>
        </div>

        <div className="flex-1 p-6 md:p-8 flex flex-col">
          {activeTab === "info" && (
            <div className="flex flex-col h-full animate-in fade-in">
              <div className="space-y-8 flex-1">
                <div className="flex flex-col sm:flex-row items-center gap-5 bg-gradient-to-r from-green-50 to-white p-6 rounded-2xl border border-green-100">
                  <div className="w-24 h-24 bg-green-700 text-white rounded-full flex items-center justify-center text-4xl font-bold shadow-lg ring-4 ring-white">
                    {displayName.charAt(0).toUpperCase()}
                  </div>
                  <div className="text-center sm:text-left">
                    <h2 className="text-2xl font-bold text-gray-800">{displayName}</h2>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-100 text-green-800 text-xs font-bold mt-2">
                      <ShieldCheck size={14} /> Anggota Koperasi Aktif
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">Detail Keanggotaan</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex items-center gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
                      <div className="w-10 h-10 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <IdCard size={20} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-gray-500 mb-0.5">Nomor Anggota</p>
                        <p className="font-bold text-gray-800 text-lg">{user.no_anggota || "-"}</p>
                      </div>
                    </div>

                    {/* Catatan: sesuaikan nama field tahun_masuk jika di DB namanya bulan_tahun_masuk */}
                    <div className="flex items-center gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
                      <div className="w-10 h-10 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                        <Calendar size={20} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-gray-500 mb-0.5">Tahun Masuk</p>
                        <p className="font-bold text-gray-800 text-lg">
                          {user.bulan_tahun_masuk || "-"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm sm:col-span-2">
                      <div className="w-10 h-10 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                        <Briefcase size={20} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-gray-500 mb-0.5">Unit Kerja / Departemen</p>
                        <p className="font-bold text-gray-800 text-lg">{user.unit_kerja || "-"}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-auto pt-8">
                <div className="border-t border-gray-100 pt-6">
                  <button type="button" onClick={() => setIsLogoutModalOpen(true)} className="w-full bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-bold py-3.5 rounded-xl transition-colors flex items-center justify-center gap-2">
                    <LogOut size={18} /> Keluar dari Akun
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "alamat" && (
            <div className="space-y-6 animate-in fade-in">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-gray-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-gray-800">Daftar Alamat Pengiriman</h2>
                  <p className="text-sm text-gray-500 mt-1">Simpan alamat agar checkout lebih cepat.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormData({ id: "", label: "Rumah", receiver_name: displayName, phone: "", full_address: "", is_default: addresses.length === 0 });
                    setIsModalOpen(true);
                  }}
                  className="bg-green-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-green-800 transition-colors w-full sm:w-auto justify-center shadow-md shrink-0"
                >
                  <Plus size={18} /> Tambah Alamat
                </button>
              </div>

              {loading ? (
                <p className="text-center text-gray-500 py-10">Memuat alamat...</p>
              ) : addresses.length === 0 ? (
                <div className="text-center py-16 bg-gray-50 rounded-3xl border-2 border-dashed border-gray-200">
                  <MapPin size={48} className="mx-auto text-gray-300 mb-4" />
                  <p className="text-gray-600 font-bold text-lg">Belum ada alamat tersimpan.</p>
                  <p className="text-sm text-gray-400 mt-1">Tambahkan alamat pertama Anda untuk mulai berbelanja.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {addresses.map((addr: any) => (
                    <div key={addr.id} className="border border-gray-200 p-4 rounded-xl flex justify-between items-start gap-4 hover:shadow-sm transition-shadow bg-white">
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-xs font-bold text-gray-500 uppercase tracking-wide">{addr.label}</span>
                          {addr.is_default && <span className="text-xs font-bold text-green-600">(Utama)</span>}
                        </div>
                        <p className="font-semibold text-gray-800 text-base">{addr.receiver_name}</p>
                        <p className="text-sm text-gray-500">{addr.phone}</p>
                        <p className="text-sm text-gray-700 pt-1">{addr.full_address}</p>
                      </div>

                      <div className="flex flex-col gap-1 shrink-0">
                        <button type="button" onClick={() => { setFormData(addr); setIsModalOpen(true); }} className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                          <Edit size={18} />
                        </button>
                        <button type="button" onClick={() => handleDelete(addr.id)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Hapus">
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {isLogoutModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden relative p-6 text-center animate-in zoom-in-95 duration-200">
            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-5">
              <AlertTriangle className="text-red-500" size={40} />
            </div>
            <h3 className="text-xl font-bold text-gray-800 mb-2">Keluar dari Akun?</h3>
            <p className="text-gray-500 text-sm mb-6 leading-relaxed">Anda harus login kembali untuk dapat mengakses fitur belanja dan riwayat pesanan.</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setIsLogoutModalOpen(false)} className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-xl hover:bg-gray-200 transition-colors">Batal</button>
              <button type="button" onClick={executeLogout} className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl transition-colors shadow-md">Ya, Keluar</button>
            </div>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden relative">
            <div className="p-5 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <h3 className="font-bold text-lg text-gray-800">{formData.id ? "Edit Alamat" : "Tambah Alamat Baru"}</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} disabled={savingAddress} className="p-2 bg-gray-200 rounded-full hover:bg-gray-300 transition-colors disabled:opacity-50">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Label Alamat</label>
                <CustomSelect value={formData.label} onChange={(val) => setFormData({ ...formData, label: val })} options={["Rumah", "Kantor", "Lainnya"]} />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Nama Penerima</label>
                <input required type="text" value={formData.receiver_name} onChange={(e) => setFormData({ ...formData, receiver_name: e.target.value })} className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none" placeholder="Nama lengkap penerima" />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">No. HP / WhatsApp</label>
                <input required type="tel" minLength={10} maxLength={15} value={formData.phone} onChange={handlePhoneChange} className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none" placeholder="08xxxxxxxxxx" />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Alamat Lengkap</label>
                <textarea required rows={3} value={formData.full_address} onChange={(e) => setFormData({ ...formData, full_address: e.target.value })} className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none" placeholder="Nama jalan, nomor rumah, RT/RW, patokan..."></textarea>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input type="checkbox" id="is_default" checked={formData.is_default} onChange={(e) => setFormData({ ...formData, is_default: e.target.checked })} className="w-4 h-4 accent-green-700 cursor-pointer" />
                <label htmlFor="is_default" className="text-sm font-medium text-gray-700 cursor-pointer">Jadikan sebagai Alamat Utama</label>
              </div>

              <div className="pt-4 flex gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} disabled={savingAddress} className="flex-1 bg-gray-100 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-200 transition-colors disabled:opacity-50">Batal</button>
                <button type="submit" disabled={savingAddress} className="flex-1 bg-[#0d631b] text-white font-bold py-3 rounded-xl hover:bg-green-800 transition-colors disabled:opacity-50">
                  {savingAddress ? "Menyimpan..." : "Simpan Alamat"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ProfilPage() {
  return <Suspense fallback={<LoadingScreen />}><ProfilContent /></Suspense>;
}