'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import FloatingBubbles from '@/components/FloatingBubbles';

interface AdminTicketItem {
  id: string;
  ticketNumber: string;
  bookingCode: string;
  userId: string;
  customerPhone: string;
  customerName: string | null;
  momoPhone: string | null;
  momoProvider: string | null;
  drawName: string;
  gameType: string;
  numbers: number[];
  bankerNumber: number | null;
  lines: number;
  stakePerLine: number;
  totalStakeGhs: number;
  minWinGhs: number;
  status: string;
  adminConfirmed: boolean;
  createdAt: string;
  dateKey: string;
}

function getRelativeDayBadge(
  dateKey: string,
  todayKey: string,
  yesterdayKey: string
): { label: string; badgeClass: string } {
  if (dateKey === todayKey) {
    return {
      label: 'Today',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    };
  }
  if (dateKey === yesterdayKey) {
    return {
      label: 'Yesterday',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    };
  }
  if (dateKey > todayKey) {
    return {
      label: 'Upcoming',
      badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    };
  }
  return {
    label: new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    badgeClass: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  };
}

const PAGE_SIZE = 10;

export default function AdminAllTicketsPage() {
  const [tickets, setTickets] = useState<AdminTicketItem[]>([]);
  const [todayKey, setTodayKey] = useState(() => new Date().toISOString().slice(0, 10));
  const [yesterdayKey, setYesterdayKey] = useState(() =>
    new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [rangeTab, setRangeTab] = useState<'today' | 'yesterday' | 'all'>('all');
  const [hideOlderHistory, setHideOlderHistory] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadTickets = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (dateFilter) {
        params.set('date', dateFilter);
      } else {
        params.set('range', rangeTab);
      }

      const res = await fetch(`/api/admin/tickets?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        setErrorMsg('Admin sign-in required to view customer tickets.');
        return;
      }

      if (res.ok && data.success) {
        setErrorMsg('');
        setTickets(Array.isArray(data.tickets) ? data.tickets : []);
        if (data.todayKey) setTodayKey(data.todayKey);
        if (data.yesterdayKey) setYesterdayKey(data.yesterdayKey);
      }
    } catch (err) {
      console.error('Failed to load admin tickets:', err);
      setErrorMsg('Unable to fetch tickets from database.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter, rangeTab]);

  useEffect(() => {
    loadTickets();
    const interval = setInterval(loadTickets, 15000);
    return () => clearInterval(interval);
  }, [loadTickets]);

  const handleConfirmTransaction = async (ticketId: string, bookingCode: string) => {
    try {
      const res = await fetch(`/api/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        alert(data?.errors?.[0] || 'Failed to confirm ticket.');
        return;
      }
      setTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, adminConfirmed: true } : t))
      );
      alert(`Ticket ${bookingCode} marked as staked/confirmed!`);
    } catch {
      alert('Network error confirming ticket.');
    }
  };

  const handleDeleteTicket = async (ticketId: string, bookingCode: string) => {
    if (!confirm(`Are you sure you want to delete ticket ${bookingCode}?`)) return;

    try {
      const res = await fetch(`/api/admin/tickets/${ticketId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setTickets((prev) => prev.filter((t) => t.id !== ticketId));
      } else {
        alert('Failed to delete ticket.');
      }
    } catch {
      alert('Network error deleting ticket.');
    }
  };

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tickets.filter((t) => {
      if (hideOlderHistory && rangeTab === 'all' && !dateFilter && !q) {
        // When hiding older history, show Today + Yesterday first
        if (t.dateKey < yesterdayKey) return false;
      }
      if (!q) return true;
      return (
        t.bookingCode.toLowerCase().includes(q) ||
        t.customerPhone.toLowerCase().includes(q) ||
        (t.momoPhone && t.momoPhone.toLowerCase().includes(q)) ||
        (t.customerName && t.customerName.toLowerCase().includes(q)) ||
        t.drawName.toLowerCase().includes(q) ||
        t.gameType.toLowerCase().includes(q) ||
        t.numbers.join(', ').includes(q)
      );
    });
  }, [tickets, searchTerm, hideOlderHistory, rangeTab, dateFilter, yesterdayKey]);

  const displayedTickets = filteredTickets.slice(0, visibleLimit);
  const hiddenByDateCount =
    hideOlderHistory && rangeTab === 'all' && !dateFilter && !searchTerm.trim()
      ? tickets.filter((t) => t.dateKey < yesterdayKey).length
      : 0;

  return (
    <div className="space-y-6 relative z-10 max-w-7xl mx-auto p-4 sm:p-6 text-white">
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden opacity-40">
        <FloatingBubbles />
      </div>

      <div className="border-b border-yellow-500/20 pb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-extrabold tracking-widest uppercase mb-2">
            <span>🎟</span> Master Customer Tickets &amp; History
          </div>
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            All Platform Tickets
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Live database feed across every player — Showing {displayedTickets.length} of{' '}
            {filteredTickets.length} matching ticket(s) ({tickets.length} total loaded).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadTickets}
            className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-yellow-500/30 text-yellow-400 text-xs font-black hover:bg-zinc-800 cursor-pointer"
          >
            ↻ Refresh
          </button>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            className="rounded-xl bg-zinc-900 border border-yellow-500/20 px-3 py-2.5 text-xs text-white font-bold focus:outline-none focus:border-yellow-400"
          />
          {dateFilter && (
            <button
              onClick={() => setDateFilter('')}
              className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Clear Date
            </button>
          )}
          <input
            type="text"
            placeholder="Search code, phone, numbers, draw..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            className="w-full sm:w-64 rounded-2xl bg-zinc-900 border border-yellow-500/20 px-4 py-2.5 text-xs text-white font-bold focus:outline-none focus:border-yellow-400 shadow-inner"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 relative z-10">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'Recent & History' },
            { id: 'today', label: `Today (${todayKey})` },
            { id: 'yesterday', label: `Yesterday (${yesterdayKey})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setRangeTab(tab.id as 'today' | 'yesterday' | 'all');
                setDateFilter('');
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                rangeTab === tab.id && !dateFilter
                  ? 'bg-amber-400 text-black'
                  : 'bg-zinc-950 border border-zinc-800 text-zinc-300 hover:border-amber-500/40'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {rangeTab === 'all' && !dateFilter && (
          <button
            onClick={() => setHideOlderHistory((prev) => !prev)}
            className="px-4 py-2 rounded-xl bg-zinc-950 border border-yellow-500/30 text-yellow-400 text-xs font-bold hover:bg-zinc-900 cursor-pointer"
          >
            {hideOlderHistory
              ? `Show Full History (${hiddenByDateCount} older hidden)`
              : 'Hide Older Days (Today & Yesterday Only)'}
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs font-bold text-red-300 relative z-10">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="text-center py-20 bg-zinc-950/80 border border-zinc-900 rounded-3xl text-zinc-400 text-xs relative z-10">
          Loading customer tickets from database...
        </div>
      ) : displayedTickets.length === 0 ? (
        <div className="text-center py-20 bg-zinc-950/80 backdrop-blur-md border border-zinc-900 rounded-3xl text-zinc-500 text-xs shadow-2xl space-y-2 relative z-10">
          <p className="text-sm font-bold text-zinc-400">No tickets found for this filter.</p>
          <p className="text-[11px] text-zinc-600">
            {hiddenByDateCount > 0
              ? `There are ${hiddenByDateCount} ticket(s) in older history — click "Show Full History" above to view them.`
              : 'Paid tickets from all customers will appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="bg-zinc-950/90 backdrop-blur-xl border border-yellow-500/30 rounded-3xl p-4 sm:p-6 shadow-2xl overflow-x-auto relative z-10 space-y-4">
          <table className="w-full text-left border-collapse text-xs min-w-[1000px]">
            <thead>
              <tr className="border-b border-zinc-900 text-yellow-400 font-extrabold uppercase tracking-wider">
                <th className="py-3 px-3">Booking Code &amp; Date</th>
                <th className="py-3 px-3">Customer Phone</th>
                <th className="py-3 px-3">Game / Draw</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Numbers to Stake</th>
                <th className="py-3 px-3">Paid (GH₵)</th>
                <th className="py-3 px-3">Min Win</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {displayedTickets.map((t) => {
                const dayBadge = getRelativeDayBadge(t.dateKey, todayKey, yesterdayKey);
                return (
                  <tr key={t.id} className="hover:bg-zinc-900/40 transition">
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-yellow-400 text-xs sm:text-sm">
                          {t.bookingCode}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${dayBadge.badgeClass}`}
                        >
                          {dayBadge.label}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 font-semibold mt-1">
                        {new Date(t.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-bold text-white">
                      <div>{t.customerPhone}</div>
                      {t.momoPhone && (
                        <div className="text-[10px] text-zinc-400">
                          MoMo: {t.momoProvider?.toUpperCase() || ''} {t.momoPhone}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 font-semibold text-zinc-300">{t.drawName}</td>
                    <td className="py-3.5 px-3 font-bold text-amber-300 uppercase">
                      {t.gameType}
                      <div className="text-[10px] text-zinc-400 font-normal">
                        {t.lines} line(s)
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        {t.numbers.map((n, i) => (
                          <span
                            key={i}
                            className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 font-mono font-black"
                          >
                            {n < 10 ? `0${n}` : n}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-black text-white">
                      GH₵ {t.totalStakeGhs.toFixed(2)}
                    </td>
                    <td className="py-3.5 px-3 font-black text-emerald-400">
                      GH₵ {t.minWinGhs.toFixed(2)}
                    </td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`px-2.5 py-1 rounded-full font-bold text-[10px] border ${
                          t.adminConfirmed
                            ? 'bg-green-500/10 text-green-400 border-green-500/30'
                            : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                        }`}
                      >
                        {t.adminConfirmed ? 'Staked ✓' : 'Paid — Stake Now'}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {!t.adminConfirmed ? (
                          <button
                            onClick={() => handleConfirmTransaction(t.id, t.bookingCode)}
                            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-[11px] uppercase tracking-wider hover:opacity-90 transition shadow cursor-pointer"
                          >
                            Mark Staked ✓
                          </button>
                        ) : (
                          <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-xl">
                            Staked ✓
                          </span>
                        )}

                        <button
                          onClick={() => handleDeleteTicket(t.id, t.bookingCode)}
                          title="Delete Ticket"
                          className="p-1.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 transition cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filteredTickets.length > displayedTickets.length && (
            <div className="pt-3 flex items-center justify-center gap-3 border-t border-zinc-900">
              <button
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="px-5 py-2.5 rounded-xl bg-zinc-900 border border-amber-500/30 text-amber-400 text-xs font-black hover:bg-zinc-800 cursor-pointer"
              >
                Load More ({filteredTickets.length - displayedTickets.length} more)
              </button>
              {displayedTickets.length > PAGE_SIZE && (
                <button
                  onClick={() => setVisibleLimit(PAGE_SIZE)}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 text-xs font-bold hover:text-white cursor-pointer"
                >
                  Collapse List
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
