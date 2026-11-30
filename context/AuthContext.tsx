// context/AuthContext.tsx
"use client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { getCurrentUser, logoutUser } from "@/app/actions/auth";

export type User = {
  id: string;
  name: string;
  role: "admin" | "customer";
  type: "admin" | "customer";
  email?: string;
  no_anggota?: string;
  unit_kerja?: string;
  bulan_tahun_masuk?: string;
} | null;

const AuthContext = createContext<{
  user: User;
  isLoading: boolean;
  isLoggingOut: boolean;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}>({
  user: null,
  isLoading: true,
  isLoggingOut: false,
  logout: async () => {},
  refreshAuth: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Fungsi untuk sinkronisasi state dengan Cookie di server
  const refreshAuth = useCallback(async () => {
    setIsLoading(true);
    try {
      const activeUser = await getCurrentUser();
      setUser(activeUser as User);
    } catch (err) {
      console.error("Gagal mendapatkan sesi:", err);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Panggil saat pertama kali aplikasi dimuat
  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      await logoutUser();
      setUser(null);
      // Tendang ke halaman login setelah logout
      window.location.href = "/login";
    } catch (error) {
      console.error("Gagal logout:", error);
    } finally {
      setIsLoggingOut(false);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, isLoggingOut, logout, refreshAuth }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);