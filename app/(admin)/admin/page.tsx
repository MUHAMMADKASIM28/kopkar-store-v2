"use client";
import { useEffect, useState, useCallback } from "react";
import {
  ShoppingBag,
  Clock,
  TrendingUp,
  ArrowRight,
  CalendarDays,
  CalendarRange,
} from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import LoadingScreen from "@/components/LoadingScreen";

export default function AdminDashboard() {
  const supabase = createClient();

  const [orders, setOrders] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({
    total: 0,
    needAction: 0,
    totalRevenue: 0,
    todayOrders: 0,
    weekOrders: 0,
    monthOrders: 0,
    todayRev: 0,
    weekRev: 0,
    monthRev: 0,
  });
  const [loading, setLoading] = useState(true);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const { data: recentOrders, error: recentErr } = await supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(5);

      if (recentErr) throw recentErr;
      setOrders(recentOrders || []);

      const { data: allOrders, error: allErr } = await supabase
        .from("orders")
        .select("total, fulfillment_status, payment_status, created_at");

      if (allErr) throw allErr;

      if (allOrders) {
        const currentTime = new Date();
        const startOfDay = new Date(
          currentTime.getFullYear(),
          currentTime.getMonth(),
          currentTime.getDate()
        ).getTime();
        const startOfWeek = startOfDay - 7 * 24 * 60 * 60 * 1000;
        const startOfMonth = startOfDay - 30 * 24 * 60 * 60 * 1000;

        const statsData = {
          total: allOrders.length,
          needAction: allOrders.filter(
            (o) =>
              o.fulfillment_status === "pending" ||
              o.payment_status === "awaiting_confirmation"
          ).length,
          totalRevenue: 0,
          todayOrders: 0,
          weekOrders: 0,
          monthOrders: 0,
          todayRev: 0,
          weekRev: 0,
          monthRev: 0,
        };

        allOrders.forEach((o) => {
          const orderDate = new Date(o.created_at).getTime();
          if (Number.isNaN(orderDate)) return;

          const orderTotal = Number(o.total) || 0;
          const isValidOrder = o.fulfillment_status !== "cancelled";

          if (isValidOrder) {
            statsData.totalRevenue += orderTotal;
          }

          if (orderDate >= startOfDay) {
            statsData.todayOrders++;
            if (isValidOrder) statsData.todayRev += orderTotal;
          }
          if (orderDate >= startOfWeek) {
            statsData.weekOrders++;
            if (isValidOrder) statsData.weekRev += orderTotal;
          }
          if (orderDate >= startOfMonth) {
            statsData.monthOrders++;
            if (isValidOrder) statsData.monthRev += orderTotal;
          }
        });

        setStats(statsData);
      }
    } catch (err) {
      console.error("Gagal load dashboard:", err);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const translateStatus = (status: string) => {
    switch (status?.toLowerCase()) {
      case "pending":
        return "Menunggu";
      case "preparing":
        return "Diproses";
      case "out_for_delivery":
        return "Dikirim";
      case "completed":
        return "Selesai";
      case "cancelled":
        return "Dibatalkan";
      default:
        return status || "-";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status?.toLowerCase()) {
      case "pending":
        return "bg-orange-100 text-orange-700";
      case "preparing":
        return "bg-blue-100 text-blue-700";
      case "out_for_delivery":
        return "bg-purple-100 text-purple-700";
      case "completed":
        return "bg-green-100 text-green-700";
      case "cancelled":
        return "bg-red-100 text-red-700";
      default:
        return "bg-gray-100 text-gray-700";
    }
  };

  if (loading) return <LoadingScreen />;

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-800 tracking-tight">
          Dashboard Overview
        </h1>
        <p className="text-gray-500 text-sm mt-1">
          Selamat datang kembali, Admin. Berikut ringkasan toko hari ini.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 flex items-center justify-between transition-transform hover:-translate-y-1">
          <div>
            <p className="text-gray-500 text-sm font-semibold mb-1">Total Pesanan</p>
            <p className="text-3xl font-bold text-gray-800">{stats.total}</p>
          </div>
          <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center">
            <ShoppingBag size={28} />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 flex items-center justify-between transition-transform hover:-translate-y-1">
          <div>
            <p className="text-gray-500 text-sm font-semibold mb-1">Perlu Tindakan</p>
            <p className="text-3xl font-bold text-orange-500">{stats.needAction}</p>
          </div>
          <div className="w-14 h-14 bg-orange-50 text-orange-500 rounded-2xl flex items-center justify-center">
            <Clock size={28} />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 flex items-center justify-between transition-transform hover:-translate-y-1">
          <div>
            <p className="text-gray-500 text-sm font-semibold mb-1">Total Pendapatan</p>
            <p className="text-2xl font-bold text-green-700">
              Rp {Number(stats.totalRevenue).toLocaleString("id-ID")}
            </p>
          </div>
          <div className="w-14 h-14 bg-green-50 text-green-600 rounded-2xl flex items-center justify-center">
            <TrendingUp size={28} />
          </div>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-bold text-gray-800 mb-3">Statistik Pesanan</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-gradient-to-br from-green-600 to-green-800 rounded-2xl p-5 shadow-md text-white">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-white/20 p-2 rounded-lg">
                <CalendarDays size={20} />
              </div>
              <span className="text-xs font-bold bg-white/20 px-2 py-1 rounded">
                Hari Ini
              </span>
            </div>
            <p className="text-3xl font-bold">
              {stats.todayOrders}{" "}
              <span className="text-sm font-normal">Pesanan</span>
            </p>
            <p className="text-sm text-green-100 mt-1">
              Pendapatan: Rp {Number(stats.todayRev).toLocaleString("id-ID")}
            </p>
          </div>

          <div className="bg-gradient-to-br from-blue-600 to-blue-800 rounded-2xl p-5 shadow-md text-white">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-white/20 p-2 rounded-lg">
                <CalendarRange size={20} />
              </div>
              <span className="text-xs font-bold bg-white/20 px-2 py-1 rounded">
                7 Hari Terakhir
              </span>
            </div>
            <p className="text-3xl font-bold">
              {stats.weekOrders}{" "}
              <span className="text-sm font-normal">Pesanan</span>
            </p>
            <p className="text-sm text-blue-100 mt-1">
              Pendapatan: Rp {Number(stats.weekRev).toLocaleString("id-ID")}
            </p>
          </div>

          <div className="bg-gradient-to-br from-purple-600 to-purple-800 rounded-2xl p-5 shadow-md text-white">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-white/20 p-2 rounded-lg">
                <CalendarDays size={20} />
              </div>
              <span className="text-xs font-bold bg-white/20 px-2 py-1 rounded">
                30 Hari Terakhir
              </span>
            </div>
            <p className="text-3xl font-bold">
              {stats.monthOrders}{" "}
              <span className="text-sm font-normal">Pesanan</span>
            </p>
            <p className="text-sm text-purple-100 mt-1">
              Pendapatan: Rp {Number(stats.monthRev).toLocaleString("id-ID")}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden animate-in fade-in">
        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
          <h2 className="text-lg font-bold text-gray-800">Pesanan Terbaru</h2>
          <Link
            href="/admin/pesanan"
            className="text-sm font-bold text-green-700 hover:text-green-800 flex items-center gap-1 group"
          >
            Lihat Semua{" "}
            <ArrowRight
              size={16}
              className="group-hover:translate-x-1 transition-transform"
            />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-gray-500 text-[11px] uppercase tracking-wider border-b border-gray-100">
                <th className="p-5 font-bold">No. Pesanan</th>
                <th className="p-5 font-bold">Pelanggan</th>
                <th className="p-5 font-bold">Total Belanja</th>
                <th className="p-5 font-bold">Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o: any) => (
                <tr
                  key={o.order_no}
                  className="border-b border-gray-50 hover:bg-gray-50/80 transition-colors"
                >
                  <td className="p-5">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="font-bold text-green-700 text-sm font-mono tracking-tight">
                        {o.order_no}
                      </span>
                      {o.order_no?.startsWith("ORD-ON") ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                          ONLINE
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700">
                          TOKO
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {new Date(o.created_at).toLocaleDateString("id-ID", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </td>
                  <td className="p-5">
                    <p className="text-sm font-bold text-gray-800">
                      {o.user_name || "Pelanggan"}
                    </p>
                  </td>
                  <td className="p-5 text-sm font-bold text-green-700">
                    Rp {Number(o.total).toLocaleString("id-ID")}
                  </td>
                  <td className="p-5">
                    <span
                      className={`text-[11px] px-3 py-1.5 rounded-lg font-bold uppercase ${getStatusColor(
                        o.fulfillment_status
                      )}`}
                    >
                      {translateStatus(o.fulfillment_status)}
                    </span>
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-10 text-center text-gray-500 font-medium">
                    Belum ada pesanan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}