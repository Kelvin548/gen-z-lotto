'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';

interface WinningNotice {
  id: string;
  bookingCode: string;
  drawName: string;
  wonAmountGhs: number;
  winnerMessage: string | null;
  payoutTransferred: boolean;
}

export default function CustomerDashboardPage() {
  const [balanceGhs, setBalanceGhs] = useState<string>('0.00');
  const [draws, setDraws] = useState<any[]>([]);
  const [winningTickets, setWinningTickets] = useState<WinningNotice[]>([]);
  const [recentLossNote, setRecentLossNote] = useState<{
    bookingCode: string;
    drawName: string;
    message: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const [walletRes, drawsRes, ticketsRes] = await Promise.all([
          fetch('/api/wallet', { cache: 'no-store' }).catch(() => null),
          fetch('/api/draws').catch(() => null),
          fetch('/api/customer/tickets', { cache: 'no-store' }).catch(() => null),
        ]);

        if (walletRes && walletRes.ok) {
          const wData = await walletRes.json();
          if (wData?.success && wData.wallet) {
            setBalanceGhs((Number(wData.wallet.availableBalanceMinor || 0) / 100).toFixed(2));
          }
        }

        if (drawsRes && drawsRes.ok) {
          const dData = await drawsRes.json();
          setDraws(Array.isArray(dData) ? dData : dData?.draws || []);
        }

        if (ticketsRes && ticketsRes.ok) {
          const tData = await ticketsRes.json();
          if (tData?.success && Array.isArray(tData.tickets)) {
            setWinningTickets(
              tData.tickets.filter((t: any) => t.status === 'WON')
            );
            const firstLostWithMsg = tData.tickets.find(
              (t: any) => t.status === 'LOST' && t.winnerMessage
            );
            if (firstLostWithMsg) {
              setRecentLossNote({
                bookingCode: firstLostWithMsg.bookingCode,
                drawName: firstLostWithMsg.drawName,
                message: firstLostWithMsg.winnerMessage,
              });
            }
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const totalWonGhs = winningTickets.reduce(
    (sum, t) => sum + Number(t.wonAmountGhs || 0),
    0
  );

  return (
    <div className="px-6 py-8 space-y-8">
      {winningTickets.length > 0 && (
        <div className="p-6 rounded-3xl bg-gradient-to-r from-emerald-950/90 via-emerald-900/50 to-amber-950/70 border border-emerald-400/60 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-400/50 text-emerald-300 text-[10px] font-black uppercase tracking-widest">
              🎉 Winner Notification
            </div>
            <h2 className="text-2xl font-black text-white">
              CONGRATULATIONS! YOU WON GH₵ {totalWonGhs.toFixed(2)}!
            </h2>
            <p className="text-xs text-emerald-200/90">
              {winningTickets[0].winnerMessage ||
                `Winning ticket ${winningTickets[0].bookingCode} (${winningTickets[0].drawName}) — ${
                  winningTickets[0].payoutTransferred
                    ? 'Paid to your Mobile Money number!'
                    : 'Your Mobile Money payout is being processed.'
                }`}
            </p>
          </div>
          <Link
            href="/customer/tickets"
            className="px-6 py-3 rounded-2xl bg-emerald-400 text-black font-black text-xs uppercase tracking-wider hover:bg-emerald-300 transition shrink-0"
          >
            View Winning Ticket →
          </Link>
        </div>
      )}

      {winningTickets.length === 0 && recentLossNote && (
        <div className="p-5 rounded-3xl bg-zinc-950/90 border border-amber-500/35 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase tracking-widest">
              💬 Draw Update • {recentLossNote.bookingCode} ({recentLossNote.drawName})
            </div>
            <p className="text-sm font-bold text-zinc-100">{recentLossNote.message}</p>
          </div>
          <Link
            href="/customer/play"
            className="px-5 py-2.5 rounded-2xl bg-amber-400 text-black font-black text-xs uppercase tracking-wider hover:bg-amber-300 transition shrink-0"
          >
            Play Next Draw →
          </Link>
        </div>
      )}

      <div className="p-8 rounded-3xl bg-gradient-to-r from-surface-card via-[#221B10] to-surface-card border border-yellow-500/25 card-gold-glow flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-xs font-bold text-yellow-400 mb-3 uppercase">
            Verified Account
          </div>
          <h1 className="text-3xl md:text-4xl font-black text-white tracking-tight">
            Welcome back, <span className="gold-gradient-text">Player</span>!
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Your secure wallet and active lottery tickets are fully synchronized.
          </p>
        </div>

        <div className="flex items-center gap-4 w-full md:w-auto">
          <div className="bg-obsidian border border-yellow-500/25 px-6 py-3 rounded-2xl flex flex-col">
            <span className="text-[10px] uppercase font-bold text-zinc-400">Available Balance</span>
            <span className="text-2xl font-black text-yellow-400">
              {loading ? '...' : `GH₵ ${balanceGhs}`}
            </span>
          </div>
          <Link href="/customer/wallet" className="px-6 py-4 rounded-2xl gold-gradient-bg text-obsidian font-bold text-sm hover:opacity-90 transition shadow-lg shadow-yellow-500/20">
            Deposit Funds
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Link href="/customer/play" className="p-6 rounded-2xl bg-surface-card border border-yellow-500/20 hover:border-yellow-500/50 transition group flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-white group-hover:text-yellow-400 transition">Quick Play 5/90 ⚡</h3>
            <p className="text-xs text-zinc-400 mt-1">Select numbers & place ticket</p>
          </div>
          <span className="text-2xl text-yellow-400 group-hover:translate-x-1 transition">→</span>
        </Link>

        <Link href="/customer/tickets" className="p-6 rounded-2xl bg-surface-card border border-yellow-500/20 hover:border-yellow-500/50 transition group flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-white group-hover:text-yellow-400 transition">My Tickets 🎟️</h3>
            <p className="text-xs text-zinc-400 mt-1">Review active & past bookings</p>
          </div>
          <span className="text-2xl text-yellow-400 group-hover:translate-x-1 transition">→</span>
        </Link>

        <Link href="/results" className="p-6 rounded-2xl bg-surface-card border border-yellow-500/20 hover:border-yellow-500/50 transition group flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-white group-hover:text-yellow-400 transition">Latest Results 🏆</h3>
            <p className="text-xs text-zinc-400 mt-1">Check winning draw numbers</p>
          </div>
          <span className="text-2xl text-yellow-400 group-hover:translate-x-1 transition">→</span>
        </Link>
      </div>

      <div className="space-y-4">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <span className="w-1.5 h-6 rounded-full bg-yellow-500"></span>
          Active National Draws
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {draws.slice(0, 3).map((draw: any, idx: number) => (
            <div key={draw.id || idx} className="p-6 rounded-2xl bg-surface-card border border-yellow-500/15 card-gold-glow flex flex-col justify-between space-y-4">
              <div>
                <span className="text-xs font-semibold text-yellow-400 px-2.5 py-1 rounded-lg bg-yellow-500/10 uppercase">
                  {draw.status || 'OPEN'}
                </span>
                <h3 className="text-lg font-bold text-white mt-3">{draw.name || `National Draw #${idx + 1}`}</h3>
                <p className="text-xs text-zinc-400 mt-1">Scheduled: {new Date(draw.scheduledAt || Date.now()).toLocaleString()}</p>
              </div>
              <Link href={`/customer/play?drawId=${draw.id}`} className="w-full py-2.5 rounded-xl bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 font-bold text-xs text-center hover:bg-yellow-500 hover:text-obsidian transition">
                Enter Draw
              </Link>
            </div>
          ))}
          {draws.length === 0 && (
            <div className="p-6 rounded-2xl bg-surface-card border border-yellow-500/15 text-zinc-400 text-sm col-span-3 text-center">
              Active draw schedules loading...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
