'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import FloatingBubbles from '@/components/FloatingBubbles';

export default function AdminDashboardPage() {
  const [stats, setStats] = useState({
    totalUsers: 0,
    todayCount: 0,
    yesterdayCount: 0,
    pendingConfirmCount: 0,
    todayStakeGhs: 0,
    totalStakeGhs: 0,
  });
  const [recentTickets, setRecentTickets] = useState<any[]>([]);
  const [todayKey, setTodayKey] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/admin/tickets?range=all', { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data.success) {
          if (data.stats) setStats(data.stats);
          if (data.todayKey) setTodayKey(data.todayKey);
          if (Array.isArray(data.tickets)) setRecentTickets(data.tickets.slice(0, 8));
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    load();
    const interval = setInterval(load, 15000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-6 relative z-10">
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden opacity-40">
        <FloatingBubbles />
      </div>

      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white">Admin Control Center</h1>
          <p className="text-zinc-400 text-xs sm:text-sm mt-1">
            Live player tickets, daily totals, and staking queue across all users.
          </p>
        </div>
        <Link
          href="/admin/tickets"
          className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase tracking-wider hover:bg-amber-300 transition"
        >
          Open All Tickets &amp; History →
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
        <div className="bg-zinc-950/80 backdrop-blur-xl p-5 rounded-2xl border border-yellow-500/20 shadow-xl space-y-1">
          <span className="text-zinc-400 text-[10px] font-semibold uppercase tracking-wider">
            Registered Players
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-white">
            {loading ? '...' : stats.totalUsers}
          </h2>
        </div>
        <div className="bg-zinc-950/80 backdrop-blur-xl p-5 rounded-2xl border border-yellow-500/20 shadow-xl space-y-1">
          <span className="text-zinc-400 text-[10px] font-semibold uppercase tracking-wider">
            Today&apos;s Tickets ({todayKey})
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-emerald-400">
            {loading ? '...' : stats.todayCount}
          </h2>
        </div>
        <div className="bg-zinc-950/80 backdrop-blur-xl p-5 rounded-2xl border border-yellow-500/20 shadow-xl space-y-1">
          <span className="text-zinc-400 text-[10px] font-semibold uppercase tracking-wider">
            Today&apos;s Stakes
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-yellow-400">
            GH₵ {stats.todayStakeGhs.toFixed(2)}
          </h2>
        </div>
        <div className="bg-zinc-950/80 backdrop-blur-xl p-5 rounded-2xl border border-yellow-500/20 shadow-xl space-y-1">
          <span className="text-zinc-400 text-[10px] font-semibold uppercase tracking-wider">
            Pending to Stake
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-amber-400">
            {loading ? '...' : stats.pendingConfirmCount}
          </h2>
        </div>
      </div>

      <div className="bg-zinc-950/85 backdrop-blur-xl p-6 rounded-3xl border border-yellow-500/25 shadow-xl space-y-4 relative z-10 overflow-x-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black uppercase tracking-wider text-yellow-400">
            Latest Customer Tickets (Across All Users)
          </h3>
          <Link href="/admin/tickets" className="text-xs font-bold text-amber-400 hover:underline">
            Search Dates &amp; Full History →
          </Link>
        </div>

        {loading ? (
          <p className="text-xs text-zinc-400 py-6 text-center">Loading tickets...</p>
        ) : recentTickets.length === 0 ? (
          <p className="text-xs text-zinc-500 py-6 text-center">
            No paid tickets yet. As soon as any customer pays via Paystack, their ticket appears here.
          </p>
        ) : (
          <table className="w-full text-left border-collapse text-xs min-w-[780px]">
            <thead>
              <tr className="border-b border-zinc-900 text-zinc-400 uppercase text-[10px]">
                <th className="py-2.5 px-2">Booking Code &amp; Date</th>
                <th className="py-2.5 px-2">Customer Phone</th>
                <th className="py-2.5 px-2">Draw &amp; Type</th>
                <th className="py-2.5 px-2">Numbers</th>
                <th className="py-2.5 px-2">Paid</th>
                <th className="py-2.5 px-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {recentTickets.map((t) => (
                <tr key={t.id} className="hover:bg-zinc-900/40">
                  <td className="py-3 px-2">
                    <div className="font-mono font-black text-amber-400">{t.bookingCode}</div>
                    <div className="text-[10px] text-zinc-400">
                      {t.dateKey === todayKey ? 'Today' : t.dateKey} •{' '}
                      {new Date(t.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </td>
                  <td className="py-3 px-2 font-bold text-white">{t.customerPhone}</td>
                  <td className="py-3 px-2 text-zinc-300">
                    {t.drawName} <span className="text-amber-400 font-bold">({t.gameType})</span>
                  </td>
                  <td className="py-3 px-2 font-mono font-bold text-amber-300">
                    {Array.isArray(t.numbers) ? t.numbers.join(', ') : ''}
                  </td>
                  <td className="py-3 px-2 font-black text-white">
                    GH₵ {Number(t.totalStakeGhs || 0).toFixed(2)}
                  </td>
                  <td className="py-3 px-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        t.adminConfirmed
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                      }`}
                    >
                      {t.adminConfirmed ? 'Staked ✓' : 'Needs Staking'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
