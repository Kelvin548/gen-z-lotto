'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

interface CustomerTicket {
  id: string;
  bookingCode: string;
  ticketNumber: string;
  drawName: string;
  gameType: string;
  numbers: number[];
  lines: number;
  stakePerLine: number;
  totalStakeGhs: number;
  minWinGhs: number;
  status: string;
  adminConfirmed: boolean;
  momoPhone: string | null;
  momoProvider: string | null;
  createdAt: string;
  dateKey: string;
}

function getDateLabel(dateKey: string): string {
  const todayKey = new Date().toISOString().slice(0, 10);
  const yesterdayKey = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterdayKey) return 'Yesterday';
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function MyTicketsPage() {
  const [tickets, setTickets] = useState<CustomerTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [viewMode, setViewMode] = useState<'recent' | 'today' | 'history'>('recent');
  const [hideOlder, setHideOlder] = useState(true);

  const loadTickets = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (selectedDate) params.set('date', selectedDate);
      const res = await fetch(`/api/customer/tickets?${params.toString()}`, {
        cache: 'no-store',
      });
      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.tickets)) {
        setUnauthorized(false);
        setTickets(data.tickets);
      }
    } catch (err) {
      console.error('Failed to load tickets:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const todayKey = new Date().toISOString().slice(0, 10);

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tickets.filter((t) => {
      if (viewMode === 'today' && !selectedDate && t.dateKey !== todayKey) {
        return false;
      }
      if (!q) return true;
      return (
        t.bookingCode.toLowerCase().includes(q) ||
        t.drawName.toLowerCase().includes(q) ||
        t.gameType.toLowerCase().includes(q) ||
        t.numbers.join(',').includes(q)
      );
    });
  }, [tickets, viewMode, selectedDate, todayKey, searchTerm]);

  const visibleTickets = useMemo(() => {
    if (viewMode === 'recent' && hideOlder && !selectedDate && !searchTerm.trim()) {
      return filteredTickets.slice(0, 5);
    }
    return filteredTickets;
  }, [filteredTickets, viewMode, hideOlder, selectedDate, searchTerm]);

  const hiddenCount = filteredTickets.length - visibleTickets.length;

  return (
    <div className="space-y-6 relative z-10 max-w-5xl mx-auto p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black tracking-tight text-white mb-1">My Ticket History</h2>
          <p className="text-xs text-zinc-400">
            All your paid stakes are recorded automatically with date and booking code.
          </p>
        </div>
        <Link
          href="/customer/play"
          className="inline-flex items-center justify-center px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 text-black font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 hover:opacity-95 transition-all"
        >
          + Place New Bet
        </Link>
      </div>

      {unauthorized ? (
        <div className="bg-zinc-950/80 border border-amber-500/30 rounded-3xl p-10 text-center space-y-4">
          <p className="text-sm font-bold text-white">Sign in with your phone number to view your tickets.</p>
          <Link
            href="/auth/login?from=/customer/tickets"
            className="inline-block px-6 py-3 rounded-2xl bg-amber-400 text-black font-black text-xs uppercase"
          >
            Sign In
          </Link>
        </div>
      ) : (
        <>
          <div className="bg-zinc-950/80 border border-zinc-800 rounded-3xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'recent', label: 'Recent' },
                { id: 'today', label: 'Today Only' },
                { id: 'history', label: `All History (${tickets.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setViewMode(tab.id as 'recent' | 'today' | 'history');
                    setSelectedDate('');
                    if (tab.id === 'history') setHideOlder(false);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                    viewMode === tab.id && !selectedDate
                      ? 'bg-amber-400 text-black'
                      : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:border-amber-500/40'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setViewMode('history');
                }}
                className="rounded-xl bg-zinc-900 border border-zinc-800 px-3 py-2 text-xs text-white font-semibold focus:outline-none focus:border-amber-400"
              />
              {selectedDate && (
                <button
                  onClick={() => setSelectedDate('')}
                  className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  Clear Date
                </button>
              )}
              <input
                type="text"
                placeholder="Search code, draw, numbers..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-xs text-white font-semibold focus:outline-none focus:border-amber-400 sm:w-56"
              />
            </div>
          </div>

          {loading ? (
            <div className="bg-zinc-950/60 border border-zinc-800 rounded-3xl p-12 text-center text-xs text-zinc-400">
              Loading your tickets...
            </div>
          ) : visibleTickets.length === 0 ? (
            <div className="bg-zinc-950/60 backdrop-blur-xl border border-zinc-800/80 rounded-3xl p-12 text-center space-y-4 shadow-xl">
              <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/30 rounded-full flex items-center justify-center mx-auto text-2xl text-amber-400">
                🎟
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">No tickets found</h3>
                <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                  {selectedDate || searchTerm
                    ? 'No tickets matched your selected date or search filter.'
                    : 'Place your first bet in the Play Arena and it will appear here immediately after Paystack payment.'}
                </p>
              </div>
              <Link
                href="/customer/play"
                className="inline-block px-6 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-amber-400 hover:border-amber-500/50 text-xs font-bold transition-all"
              >
                Go to Play Arena
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="bg-zinc-950/80 backdrop-blur-xl border border-zinc-800/80 hover:border-amber-500/40 rounded-3xl p-6 shadow-xl transition-all space-y-4 text-white"
                >
                  <div className="flex flex-wrap items-center justify-between border-b border-zinc-900 pb-4 gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-black font-mono text-amber-400">
                        {ticket.bookingCode}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                        {getDateLabel(ticket.dateKey)}
                      </span>
                      <span className="text-xs font-semibold text-zinc-400">
                        {new Date(ticket.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10px] font-black uppercase tracking-widest">
                        {ticket.gameType}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-black uppercase tracking-widest">
                        {ticket.adminConfirmed ? 'Staked ✓' : ticket.status}
                      </span>
                    </div>
                  </div>

                  <div className="text-xs text-zinc-300">
                    Draw: <strong className="text-white">{ticket.drawName}</strong> • Lines:{' '}
                    <strong className="text-white">{ticket.lines}</strong>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest block">
                      Selected Numbers:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {ticket.numbers.map((num, i) => (
                        <div
                          key={i}
                          className="w-10 h-10 rounded-xl bg-amber-400 text-black font-black text-xs flex items-center justify-center shadow-md shadow-amber-400/20"
                        >
                          {num < 10 ? `0${num}` : num}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pt-3 border-t border-zinc-900 gap-2 text-xs">
                    <div className="text-zinc-400">
                      Total Paid:{' '}
                      <strong className="text-amber-400">
                        GH₵ {ticket.totalStakeGhs.toFixed(2)}
                      </strong>
                    </div>
                    <div className="text-zinc-400">
                      Payment:{' '}
                      <strong className="text-white">
                        {ticket.momoProvider
                          ? `${ticket.momoProvider.toUpperCase()} MoMo (${ticket.momoPhone || ''})`
                          : 'Paystack'}
                      </strong>
                    </div>
                  </div>
                </div>
              ))}

              {hiddenCount > 0 && (
                <div className="text-center pt-2">
                  <button
                    onClick={() => {
                      setHideOlder(false);
                      setViewMode('history');
                    }}
                    className="px-6 py-3 rounded-2xl bg-zinc-900 border border-amber-500/30 text-amber-400 text-xs font-black uppercase tracking-wider hover:bg-zinc-800 cursor-pointer"
                  >
                    View Older Ticket History ({hiddenCount} hidden)
                  </button>
                </div>
              )}

              {viewMode === 'history' && filteredTickets.length > 5 && !selectedDate && (
                <div className="text-center pt-2">
                  <button
                    onClick={() => {
                      setHideOlder(true);
                      setViewMode('recent');
                    }}
                    className="px-5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-xs font-bold cursor-pointer"
                  >
                    Hide Older Tickets (Show Latest 5)
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
