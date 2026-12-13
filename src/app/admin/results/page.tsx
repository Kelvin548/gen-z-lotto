'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import FloatingBubbles from '@/components/FloatingBubbles';

const drawsList = [
  'NLA VAG Monday', 'Moon Rush Monday', 'Monday Special',
  'NLA VAG Tuesday', 'Moon Rush Tuesday', 'Lucky Tuesday',
  'NLA VAG Wednesday', 'Moon Rush Wednesday', 'Midweek',
  'NLA VAG Thursday', 'Moon Rush Thursday', 'Fortune Thursday',
  'NLA VAG Friday', 'Moon Rush Friday', 'Friday Bonanza',
  'NLA VAG Saturday', 'Moon Rush Saturday', 'National', 'Aseda Sunday'
];

interface PublishedResultItem {
  id: string;
  drawName: string;
  date: string;
  winningNumbers: string[];
  machineNumbers: string[];
}

interface WinnerMatchItem {
  ticketId: string;
  bookingCode: string;
  customerPhone: string;
  momoPhone: string | null;
  momoProvider: string | null;
  gameType: string;
  numbers: number[];
  matchedNumbers: number[];
  wonAmountGhs: number;
  payoutTransferred?: boolean;
}

interface EvaluationBannerData {
  drawName: string;
  date: string;
  totalEvaluated: number;
  winnersCount: number;
  totalWinGhs: number;
  winners: WinnerMatchItem[];
}

export default function AdminResultsPage() {
  const [selectedDraw, setSelectedDraw] = useState(drawsList[0]);
  const [drawDate, setDrawDate] = useState(new Date().toISOString().split('T')[0]);
  const [winningNumbers, setWinningNumbers] = useState<string[]>(['', '', '', '', '']);
  const [machineNumbers, setMachineNumbers] = useState<string[]>(['', '', '', '', '']);
  const [publishedResults, setPublishedResults] = useState<PublishedResultItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [payingTicketId, setPayingTicketId] = useState<string | null>(null);
  const [payingAll, setPayingAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [evaluationBanner, setEvaluationBanner] = useState<EvaluationBannerData | null>(null);

  const loadResults = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/results', { cache: 'no-store' });
      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        setErrorMsg('Admin sign-in required to publish or manage results.');
        return;
      }

      if (res.ok && data.success && Array.isArray(data.results)) {
        setErrorMsg('');
        setPublishedResults(data.results);
      }
    } catch (err) {
      console.error('Failed to fetch admin results:', err);
      setErrorMsg('Unable to load published results.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const handleWinNumChange = (index: number, val: string) => {
    const updated = [...winningNumbers];
    updated[index] = val;
    setWinningNumbers(updated);
  };

  const handleMachNumChange = (index: number, val: string) => {
    const updated = [...machineNumbers];
    updated[index] = val;
    setMachineNumbers(updated);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (winningNumbers.some((num) => !num)) {
      alert('Please fill in all 5 winning numbers.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = editingId
        ? `/api/admin/results/${editingId}`
        : '/api/admin/results';
      const method = editingId ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drawName: selectedDraw,
          date: drawDate,
          winningNumbers,
          machineNumbers,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data?.errors?.[0] || 'Failed to save draw results.');
        return;
      }

      if (data.evaluation) {
        setEvaluationBanner({
          drawName: selectedDraw,
          date: drawDate,
          totalEvaluated: data.evaluation.totalEvaluated ?? 0,
          winnersCount: data.evaluation.winnersCount ?? 0,
          totalWinGhs: data.evaluation.totalWinGhs ?? 0,
          winners: Array.isArray(data.evaluation.winners) ? data.evaluation.winners : [],
        });
      }

      setEditingId(null);
      setWinningNumbers(['', '', '', '', '']);
      setMachineNumbers(['', '', '', '', '']);
      await loadResults();
    } catch {
      alert('Network error publishing draw results.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckTickets = async (resItem: PublishedResultItem) => {
    setCheckingId(resItem.id);
    try {
      const res = await fetch('/api/admin/results/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resultId: resItem.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        alert(data?.errors?.[0] || 'Failed to check tickets for this draw.');
        return;
      }
      if (data.evaluation) {
        setEvaluationBanner({
          drawName: resItem.drawName,
          date: resItem.date,
          totalEvaluated: data.evaluation.totalEvaluated ?? 0,
          winnersCount: data.evaluation.winnersCount ?? 0,
          totalWinGhs: data.evaluation.totalWinGhs ?? 0,
          winners: Array.isArray(data.evaluation.winners) ? data.evaluation.winners : [],
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch {
      alert('Network error checking tickets.');
    } finally {
      setCheckingId(null);
    }
  };

  const handlePayToWallet = async (winner: WinnerMatchItem) => {
    if (
      !confirm(
        `Credit GH₵ ${Number(winner.wonAmountGhs).toFixed(2)} directly to ${
          winner.momoPhone || winner.customerPhone
        }'s system Wallet?`
      )
    ) {
      return;
    }

    setPayingTicketId(winner.ticketId);
    try {
      const res = await fetch(`/api/admin/tickets/${winner.ticketId}/payout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'wallet' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        alert(data?.errors?.[0] || 'Failed to credit winner wallet.');
        return;
      }

      setEvaluationBanner((prev) =>
        prev
          ? {
              ...prev,
              winners: prev.winners.map((w) =>
                w.ticketId === winner.ticketId
                  ? { ...w, payoutTransferred: true }
                  : w
              ),
            }
          : prev
      );
    } catch {
      alert('Network error crediting winner wallet.');
    } finally {
      setPayingTicketId(null);
    }
  };

  const handlePayAllToWallet = async () => {
    if (!evaluationBanner) return;
    const unpaid = evaluationBanner.winners.filter((w) => !w.payoutTransferred);
    if (unpaid.length === 0) return;

    if (
      !confirm(
        `Credit ${unpaid.length} unpaid winner(s) directly to their system Wallets?`
      )
    ) {
      return;
    }

    setPayingAll(true);
    try {
      for (const winner of unpaid) {
        const res = await fetch(`/api/admin/tickets/${winner.ticketId}/payout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'wallet' }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success) {
          setEvaluationBanner((prev) =>
            prev
              ? {
                  ...prev,
                  winners: prev.winners.map((w) =>
                    w.ticketId === winner.ticketId
                      ? { ...w, payoutTransferred: true }
                      : w
                  ),
                }
              : prev
          );
        }
      }
    } finally {
      setPayingAll(false);
    }
  };

  const handleEdit = (res: PublishedResultItem) => {
    setEditingId(res.id);
    setSelectedDraw(res.drawName);
    setDrawDate(res.date);
    setWinningNumbers(res.winningNumbers);
    setMachineNumbers(
      res.machineNumbers.length === 5
        ? res.machineNumbers.map((m) => (m === '--' ? '' : m))
        : ['', '', '', '', '']
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (
      !confirm(
        'Are you sure you want to delete this result? It will be removed from all customer portals.'
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/results/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setPublishedResults((prev) => prev.filter((r) => r.id !== id));
      } else {
        alert('Failed to delete result.');
      }
    } catch {
      alert('Network error deleting result.');
    }
  };

  return (
    <div className="space-y-6 relative z-10 max-w-3xl mx-auto text-white p-2 sm:p-4">
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden opacity-40">
        <FloatingBubbles />
      </div>

      <div className="border-b border-yellow-500/20 pb-4 relative z-10">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-extrabold tracking-widest uppercase mb-1.5">
          <span>⚙️</span> Admin Control Panel
        </div>
        <h2 className="text-2xl font-black tracking-tight text-white">Publish &amp; Manage Results</h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Published winning numbers automatically verify matching customer tickets for that draw &amp; date and alert you immediately.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs font-bold text-red-300 relative z-10 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <a
            href="/auth/login?from=/admin/results"
            className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-black uppercase text-[11px]"
          >
            Sign In
          </a>
        </div>
      )}

      {evaluationBanner && (
        <div
          className={`relative z-10 rounded-2xl p-4 sm:p-5 border shadow-xl space-y-3 ${
            evaluationBanner.winnersCount > 0
              ? 'bg-emerald-950/85 border-emerald-400/50'
              : 'bg-zinc-950/90 border-amber-500/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-emerald-300">
                {evaluationBanner.winnersCount > 0
                  ? '🏆 WINNER ALERT — TICKETS MATCHED!'
                  : '✓ TICKET VERIFICATION COMPLETE'}
              </div>
              <h3 className="text-base font-black text-white mt-0.5">
                {evaluationBanner.drawName} ({evaluationBanner.date}) — Checked{' '}
                {evaluationBanner.totalEvaluated} ticket(s)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {evaluationBanner.winners.some((w) => !w.payoutTransferred) && (
                <button
                  type="button"
                  onClick={handlePayAllToWallet}
                  disabled={payingAll}
                  className="px-4 py-2 rounded-xl bg-yellow-400 text-black font-black text-xs uppercase tracking-wider hover:bg-yellow-300 transition disabled:opacity-50"
                >
                  {payingAll ? 'Paying All...' : '💰 Pay All to Wallet'}
                </button>
              )}
              <Link
                href="/admin/tickets"
                className="px-4 py-2 rounded-xl bg-emerald-400 text-black font-black text-xs uppercase tracking-wider hover:bg-emerald-300 transition"
              >
                Open All Tickets &amp; Pay Winners →
              </Link>
            </div>
          </div>

          {evaluationBanner.winnersCount > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-bold text-emerald-200">
                Found {evaluationBanner.winnersCount} winning ticket(s) totaling GH₵{' '}
                {evaluationBanner.totalWinGhs.toFixed(2)}. Notify them &amp; send MoMo payouts from All Tickets:
              </p>
              <div className="space-y-2">
                {evaluationBanner.winners.map((w) => (
                  <div
                    key={w.ticketId}
                    className="rounded-xl bg-black/40 border border-emerald-500/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-black text-yellow-400 mr-2">
                        {w.bookingCode}
                      </span>
                      <span className="font-bold text-white">
                        {w.momoPhone || w.customerPhone}
                      </span>
                      <span className="text-zinc-400 ml-2">({w.gameType})</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-emerald-300 font-bold">
                        Matched: {w.matchedNumbers.map((n) => (n < 10 ? `0${n}` : n)).join(', ')}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-400 text-black font-black">
                        WON GH₵ {Number(w.wonAmountGhs).toFixed(2)}
                      </span>
                      {w.payoutTransferred ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-black">
                          ✓ Paid to Wallet
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePayToWallet(w)}
                          disabled={payingTicketId === w.ticketId || payingAll}
                          className="px-2.5 py-1 rounded-lg bg-yellow-400 text-black font-black hover:bg-yellow-300 transition disabled:opacity-50"
                        >
                          {payingTicketId === w.ticketId ? 'Paying...' : '💰 Pay to Wallet'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-400">
              Result saved and synced. No staked tickets matched winning combinations for{' '}
              {evaluationBanner.drawName} on {evaluationBanner.date}.
            </p>
          )}
        </div>
      )}

      <form onSubmit={handlePublish} className="bg-zinc-950/90 backdrop-blur-xl border border-yellow-500/30 rounded-2xl p-4 sm:p-6 shadow-2xl space-y-4 relative z-10">
        <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
          <h3 className="text-sm font-black text-yellow-400 tracking-wide">
            {editingId ? '✏️ Edit Published Result' : '➕ Publish New Draw Result'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setWinningNumbers(['', '', '', '', '']);
                setMachineNumbers(['', '', '', '', '']);
              }}
              className="text-xs text-zinc-400 hover:text-white cursor-pointer font-bold underline"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-[10px] font-extrabold uppercase tracking-widest text-yellow-400">Select Draw Name</label>
            <div className="relative">
              <select
                value={selectedDraw}
                onChange={(e) => setSelectedDraw(e.target.value)}
                className="w-full rounded-xl bg-zinc-900 border border-yellow-500/20 px-3.5 py-3 text-xs font-bold text-white focus:outline-none focus:border-yellow-400 cursor-pointer appearance-none shadow-inner"
              >
                {drawsList.map((draw) => (
                  <option key={draw} value={draw} className="bg-zinc-900 text-white">{draw}</option>
                ))}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-yellow-400 text-xs">
                ▼
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-extrabold uppercase tracking-widest text-yellow-400">Draw Date</label>
            <input
              type="date"
              value={drawDate}
              onChange={(e) => setDrawDate(e.target.value)}
              className="w-full rounded-xl bg-zinc-900 border border-yellow-500/20 px-3.5 py-3 text-xs font-bold text-white focus:outline-none focus:border-yellow-400 cursor-pointer shadow-inner uppercase tracking-wider"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-extrabold uppercase tracking-widest text-yellow-400 flex items-center gap-1.5">
            <span>⚡</span> Winning Numbers (5 Required)
          </label>
          <div className="grid grid-cols-5 gap-2">
            {winningNumbers.map((num, idx) => (
              <input
                key={idx}
                type="number"
                min="1"
                max="90"
                placeholder={`#${idx + 1}`}
                value={num}
                onChange={(e) => handleWinNumChange(idx, e.target.value)}
                className="h-12 rounded-xl bg-zinc-900 border border-yellow-500/30 text-center text-base font-black text-yellow-400 focus:outline-none focus:border-yellow-400 shadow-inner"
                required
              />
            ))}
          </div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-zinc-900">
          <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
            <span>⚙️</span> Machine Numbers (Optional)
          </label>
          <div className="grid grid-cols-5 gap-2">
            {machineNumbers.map((num, idx) => (
              <input
                key={idx}
                type="number"
                min="1"
                max="90"
                placeholder={`M${idx + 1}`}
                value={num}
                onChange={(e) => handleMachNumChange(idx, e.target.value)}
                className="h-11 rounded-xl bg-zinc-900 border border-zinc-800 text-center text-xs font-bold text-zinc-300 focus:outline-none focus:border-yellow-400 shadow-inner"
              />
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-xs uppercase tracking-wider hover:opacity-90 disabled:opacity-50 transition shadow-md shadow-yellow-500/20 cursor-pointer"
        >
          {submitting
            ? 'Saving & Checking Tickets...'
            : editingId
            ? 'Update Published Result & Re-Check Tickets'
            : 'Publish Results & Check Winners →'}
        </button>
      </form>

      <div className="space-y-3 relative z-10">
        <h3 className="text-base font-black text-white">Manage Existing Results</h3>
        {loading ? (
          <div className="text-center py-10 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-zinc-400 text-xs">
            Loading published results...
          </div>
        ) : publishedResults.length === 0 ? (
          <div className="text-center py-10 bg-zinc-950/60 backdrop-blur-md border border-zinc-800 rounded-2xl text-zinc-500 text-xs">
            No results published yet.
          </div>
        ) : (
          <div className="space-y-3">
            {publishedResults.map((res) => (
              <div key={res.id} className="bg-zinc-950/85 backdrop-blur-md border border-yellow-500/20 hover:border-yellow-500/40 transition rounded-2xl p-4 shadow-xl space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                  <span className="text-xs font-black text-white">{res.drawName}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 font-bold">{res.date}</span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-zinc-500 font-extrabold uppercase text-[9px] mr-1">Win:</span>
                    {res.winningNumbers.map((n, i) => (
                      <span key={i} className="w-7 h-7 rounded-lg bg-amber-400 text-black font-black text-xs flex items-center justify-center shadow">
                        {n}
                      </span>
                    ))}
                  </div>
                  {res.machineNumbers && res.machineNumbers.some((m) => m !== '--') && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-zinc-500 font-extrabold uppercase text-[9px] mr-1">Mach:</span>
                      {res.machineNumbers.map((m, i) => (
                        <span key={i} className="w-6 h-6 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 font-bold text-[10px] flex items-center justify-center">
                          {m}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-zinc-900">
                  <button
                    disabled={checkingId === res.id}
                    onClick={() => handleCheckTickets(res)}
                    className="flex-1 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold hover:bg-emerald-500 hover:text-black disabled:opacity-50 transition cursor-pointer shadow"
                  >
                    {checkingId === res.id ? 'Checking...' : 'Check Winners'}
                  </button>
                  <button
                    onClick={() => handleEdit(res)}
                    className="flex-1 py-1.5 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[11px] font-bold hover:bg-yellow-500 hover:text-black transition cursor-pointer shadow"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => handleDelete(res.id)}
                    className="flex-1 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-[11px] font-bold hover:bg-red-500 hover:text-white transition cursor-pointer shadow"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
