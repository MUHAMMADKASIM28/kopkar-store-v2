"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import { useToast } from "@/context/ToastContext";
import { createClient } from "@/lib/supabase/client";
import { Plus, Edit, Search, X, Loader2 } from "lucide-react";
import LoadingScreen from "@/components/LoadingScreen";
import CustomSelect from "@/components/ui/CustomSelect";

function UsersContent() {
  const supabase = createClient();
  const { showToast } = useToast();

  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [formData, setFormData] = useState<any>({
    email: "",
    name: "",
    role: "customer",
    is_member: false,
    member_no: "",
    sap: "",
    nik: "",
  });

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setUsers(data || []);
    } catch (err: any) {
      showToast(err.message || "Gagal memuat data user", "error");
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanEmail = String(formData.email || "").trim().toLowerCase();
    const cleanName = String(formData.name || "").trim();

    if (!cleanEmail || !cleanName) {
      return showToast("Nama lengkap dan email wajib diisi.", "error");
    }

    setIsSaving(true);
    try {
      const payload = {
        email: cleanEmail,
        name: cleanName,
        role: formData.role === "admin" ? "admin" : "customer",
        is_member: Boolean(formData.is_member),
        member_no: String(formData.member_no || "").trim(),
        sap: String(formData.sap || "").trim(),
        nik: String(formData.nik || "").trim(),
      };

      if (editingEmail) {
        const { error } = await supabase
          .from("users")
          .update(payload)
          .eq("email", editingEmail);

        if (error) throw error;
        showToast("Data user berhasil diperbarui", "success");
      } else {
        const { error } = await supabase
          .from("users")
          .insert([payload]);

        if (error) throw error;
        showToast("Data user berhasil ditambahkan", "success");
      }

      setIsModalOpen(false);
      await fetchUsers();
    } catch (err: any) {
      showToast("Gagal: " + (err.message || "Terjadi kesalahan"), "error");
    } finally {
      setIsSaving(false);
    }
  };

  const openEditModal = (u: any) => {
    setEditingEmail(u.email);
    setFormData({
      email: u.email || "",
      name: u.name || "",
      role: u.role === "admin" ? "admin" : "customer",
      is_member: Boolean(u.is_member),
      member_no: u.member_no || "",
      sap: u.sap || "",
      nik: u.nik || "",
    });
    setIsModalOpen(true);
  };

  const openAddModal = () => {
    setEditingEmail(null);
    setFormData({
      email: "",
      name: "",
      role: "customer",
      is_member: false,
      member_no: "",
      sap: "",
      nik: "",
    });
    setIsModalOpen(true);
  };

  const filteredUsers = users.filter(
    (u) =>
      String(u.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(u.email || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(u.member_no || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(u.sap || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Kelola User</h1>
          <p className="text-gray-500 text-sm mt-1">
            Kelola akses admin dan data anggota koperasi
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d631b] hover:bg-green-800 text-white font-bold text-sm shadow-md transition-all w-fit"
        >
          <Plus size={18} /> Tambah User
        </button>
      </div>

      <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
        <div className="relative w-full md:w-96">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            size={18}
          />
          <input
            type="text"
            placeholder="Cari nama, email, no. anggota, atau SAP..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 border-none text-sm focus:ring-2 focus:ring-green-500 outline-none transition-all"
          />
        </div>
      </div>

      {loading && users.length === 0 ? (
        <LoadingScreen />
      ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden animate-in fade-in">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/50 text-gray-500 text-xs uppercase tracking-wider border-b border-gray-100">
                  <th className="p-4 font-bold">Nama Lengkap</th>
                  <th className="p-4 font-bold">Email</th>
                  <th className="p-4 font-bold">No. Anggota / SAP</th>
                  <th className="p-4 font-bold">Role Akses</th>
                  <th className="p-4 font-bold text-center">Status Anggota</th>
                  <th className="p-4 font-bold text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-10 text-center text-gray-500">
                      User tidak ditemukan.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u: any) => (
                    <tr
                      key={u.email}
                      className="border-b border-gray-50 hover:bg-gray-50 transition-colors group"
                    >
                      <td className="p-4">
                        <p className="font-bold text-gray-800 text-sm">{u.name}</p>
                      </td>
                      <td className="p-4 text-sm text-gray-600">{u.email}</td>
                      <td className="p-4 text-xs text-gray-600">
                        <div>Anggota: <b>{u.member_no || "-"}</b></div>
                        <div>SAP: <b>{u.sap || "-"}</b></div>
                      </td>
                      <td className="p-4">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                            u.role === "admin"
                              ? "bg-purple-100 text-purple-700"
                              : "bg-blue-100 text-blue-700"
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            u.is_member
                              ? "bg-green-100 text-green-700"
                              : "bg-gray-100 text-gray-500"
                          }`}
                        >
                          {u.is_member ? "Anggota Koperasi" : "Umum"}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Edit User"
                        >
                          <Edit size={16} />
                        </button>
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
                {editingEmail ? "Edit User" : "Tambah User Baru"}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving}
                className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 transition-colors disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  required
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none"
                  placeholder="Contoh: Budi Santoso"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-1.5">Email</label>
                <input
                  required
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  disabled={!!editingEmail}
                  className="w-full bg-gray-50 border border-gray-200 p-3 rounded-xl focus:ring-2 focus:ring-green-500 outline-none disabled:opacity-50"
                  placeholder="budi@kopkar.id"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    No. Anggota
                  </label>
                  <input
                    type="text"
                    value={formData.member_no}
                    onChange={(e) =>
                      setFormData({ ...formData, member_no: e.target.value })
                    }
                    className="w-full bg-gray-50 border border-gray-200 p-2.5 rounded-xl text-sm outline-none"
                    placeholder="AGT-001"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    No. SAP
                  </label>
                  <input
                    type="text"
                    value={formData.sap}
                    onChange={(e) => setFormData({ ...formData, sap: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 p-2.5 rounded-xl text-sm outline-none"
                    placeholder="100234"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">NIK</label>
                  <input
                    type="text"
                    value={formData.nik}
                    onChange={(e) => setFormData({ ...formData, nik: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 p-2.5 rounded-xl text-sm outline-none"
                    placeholder="7302..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Role Akses
                  </label>
                  <CustomSelect
                    value={formData.role === "admin" ? "Admin" : "Pelanggan"}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        role: val === "Admin" ? "admin" : "customer",
                      })
                    }
                    options={["Pelanggan", "Admin"]}
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    Anggota Koperasi?
                  </label>
                  <CustomSelect
                    value={formData.is_member ? "Ya (Anggota)" : "Bukan (Umum)"}
                    onChange={(val) =>
                      setFormData({ ...formData, is_member: val === "Ya (Anggota)" })
                    }
                    options={["Bukan (Umum)", "Ya (Anggota)"]}
                  />
                </div>
              </div>

              <div className="pt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="flex-1 bg-gray-100 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-200 transition-colors disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 bg-[#0d631b] text-white font-bold py-3 rounded-xl hover:bg-green-800 transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="animate-spin" size={18} /> Menyimpan...
                    </>
                  ) : (
                    "Simpan User"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminUsers() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <UsersContent />
    </Suspense>
  );
}