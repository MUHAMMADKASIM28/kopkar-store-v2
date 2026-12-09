"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { loginAdmin } from "@/app/actions/admin-auth";
import { useAuth } from "@/context/AuthContext";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminLoginPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isAuthLoading || !user) return;
    router.replace(user.role === "admin" ? "/admin" : "/");
  }, [user, isAuthLoading, router]);


  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!navigator.onLine) {
      setError("Tidak ada koneksi internet. Periksa jaringan Anda, lalu coba lagi.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await loginAdmin(email.trim().toLowerCase(), password);
      if (!result.success) {
        setError(result.message || "Email atau password salah.");
        setLoading(false);
        return;
      }
      window.location.href = "/admin";
    } catch (err: any) {
      setError(err?.message || "Terjadi gangguan saat login. Silakan coba kembali.");
      setLoading(false);
    }
  };

  if (isAuthLoading || user) {
    return <div className="min-h-screen flex items-center justify-center bg-[#f9f9ff] text-sm text-gray-500">Memeriksa sesi...</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f9f9ff] p-4">
      <div className="bg-white p-6 md:p-8 rounded-3xl shadow-xl w-full max-w-md border border-gray-100">
        <div className="text-center mb-8 flex flex-col items-center">
          <img
            src="/logo.png"
            alt="Logo Kopkar"
            className="w-20 h-20 object-contain mb-4"
            referrerPolicy="no-referrer"
          />
          <h1 className="text-2xl font-bold text-gray-800 mb-1">Portal Admin</h1>
          <p className="text-gray-500 text-sm">Masuk menggunakan akun pengurus</p>
        </div>

        {error && (
          <div
            role="alert"
            aria-live="polite"
            className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm font-medium border border-red-200 text-center"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">
              Email
            </label>
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
              placeholder="Masukkan Email"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 pr-12 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
                placeholder="Masukkan Password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 px-4 flex items-center text-gray-500 hover:text-[#0d631b] bg-transparent border-0 shadow-none outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 rounded-r-xl"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#0d631b] hover:bg-[#2e7d32] text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-70 mt-2 flex justify-center items-center"
          >
            {loading ? (
              <>
                <span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4 mr-2"></span>
                Memeriksa...
              </>
            ) : "Masuk"}
          </button>
        </form>
      </div>
    </div>
  );
}
