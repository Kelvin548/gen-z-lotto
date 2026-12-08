'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

interface AdminWalletTx {
  id: string;
  reference: string;
  type: string;
  status: string;
  amountGhs: number;
  currency: string;
  paymentProvider: string | null;
  userPhone: string;
  userName: string | null;
  metadata: Record<string, any> | null;
  createdAt: string;
}

export default function AdminWalletLedgerPage() {
  const [transactions, setTransactions] = useState<AdminWalletTx[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PENDING_WITHDRAWALS'>('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const loadTransactions = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/wallet', { cache: 'no-store' });
      const data = await res.json();
      if (res.status === 401 || res.status === 403) {
        setErrorMsg('Admin sign-in required to view wallet ledger.');
        return;
      }
      if (res.ok && data.success) {
        setErrorMsg('');
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      }
    } catch {
      setErrorMsg('Failed to load wallet ledger from database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const handleMarkWithdrawalPaid = async (tx: AdminWalletTx) => {
    if (
      !confirm(
        `Confirm MoMo payout of GH₵ ${tx.amountGhs.toFixed(2)} for ${tx.reference}?`
      )
    ) {
      return;
    }

    setBusyId(tx.id);
    try {
      const res = await fetch(`/api/admin/wallet/${tx.id}`, {
        method: 'PATCH',
      });
      if (res.ok) {
        setTransactions((prev) =>
          prev.map((item) =>
            item.id === tx.id ? { ...item, status: 'COMPLETED' } : item
          )
        );
      } else {
        alert('Failed to mark withdrawal paid.');
      }
    } catch {
      alert('Network error updating transaction.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingWithdrawalsCount = useMemo(
    () =>
      transactions.filter(
        (tx) => tx.type === 'WITHDRAWAL' && tx.status === 'PENDING'
      ).length,
    [transactions]
  );

  const filteredTransactions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (
        typeFilter === 'PENDING_WITHDRAWALS' &&
        !(tx.type === 'WITHDRAWAL' && tx.status === 'PENDING')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tx.reference.toLowerCase().includes(q) ||
        tx.userPhone.toLowerCase().includes(q) ||
        (tx.userName && tx.userName.toLowerCase().includes(q)) ||
        tx.type.toLowerCase().includes(q) ||
        (tx.metadata?.momoPhone &&
          String(tx.metadata.momoPhone).toLowerCase().includes(q))
      );
    });
  }, [transactions, searchTerm, typeFilter]);

  const totalVolume = useMemo(
    () =>
      transactions
        .filter((tx) => tx.status === 'COMPLETED')
        .reduce((acc, tx) => acc + Math.abs(Number(tx.amountGhs || 0)), 0),
    [transactions]
  );

  return (
    <div className="space-y-6 relative z-10 max-w-7xl mx-auto p-6 text-white">
      <div className="border-b border-yellow-500/20 pb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-extrabold tracking-widest uppercase mb-2">
            <span>💳</span> Financial Audit
          </div>
          <h2 className="text-3xl font-black tracking-tight text-white">
            Wallet Ledger &amp; Transactions
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Live database feed of wallet uploads, bet stakes, withdrawals, and winning payouts.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            onClick={loadTransactions}
            className="px-4 py-3 rounded-2xl bg-zinc-900 border border-yellow-500/30 text-yellow-400 text-xs font-black hover:bg-zinc-800 cursor-pointer"
          >
            ↻ Refresh
          </button>
          <input
            type="text"
            placeholder="Search ref, phone, type..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full sm:w-64 rounded-2xl bg-zinc-900 border border-yellow-500/20 px-4 py-3 text-xs text-white font-bold focus:outline-none focus:border-yellow-400 shadow-inner"
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs font-bold text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setTypeFilter('ALL')}
          className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
            typeFilter === 'ALL'
              ? 'bg-amber-400 text-black'
              : 'bg-zinc-950 border border-zinc-800 text-zinc-300'
          }`}
        >
          All Transactions ({transactions.length})
        </button>
        <button
          onClick={() => setTypeFilter('PENDING_WITHDRAWALS')}
          className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
            typeFilter === 'PENDING_WITHDRAWALS'
              ? 'bg-emerald-400 text-black'
              : 'bg-zinc-950 border border-zinc-800 text-zinc-300'
          }`}
        >
          Pending Withdrawals ({pendingWithdrawalsCount})
        </button>
      </div>

      <div className="bg-zinc-950/90 border border-yellow-500/30 rounded-3xl p-6 shadow-2xl overflow-x-auto space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <h3 className="text-sm font-black uppercase tracking-wider text-yellow-400">
            Platform Transactions
          </h3>
          <div className="px-4 py-2 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs font-bold">
            Completed Volume:{' '}
            <span className="text-amber-400 font-black ml-1">
              GH₵ {totalVolume.toFixed(2)}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-16 text-zinc-400 text-xs">
            Loading wallet transactions...
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="text-center py-16 text-zinc-500 text-xs">
            No transactions found matching your filter.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs min-w-[850px]">
            <thead>
              <tr className="border-b border-zinc-900 text-yellow-400 font-extrabold uppercase tracking-wider">
                <th className="py-4 px-4">Reference &amp; Timestamp</th>
                <th className="py-4 px-4">User / MoMo</th>
                <th className="py-4 px-4">Type</th>
                <th className="py-4 px-4">Amount (GH₵)</th>
                <th className="py-4 px-4">Status / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {filteredTransactions.map((tx) => {
                const isCredit =
                  tx.type === 'DEPOSIT' || tx.type === 'WINNING_CREDIT';
                const momoPhone = tx.metadata?.momoPhone;
                const momoProvider = tx.metadata?.momoProvider;

                return (
                  <tr key={tx.id} className="hover:bg-zinc-900/40 transition">
                    <td className="py-4 px-4">
                      <div className="font-mono font-bold text-amber-400">
                        {tx.reference}
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        {new Date(tx.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-4 px-4 font-bold text-white">
                      <div>{tx.userPhone}</div>
                      {momoPhone && (
                        <div className="text-[10px] text-emerald-300">
                          MoMo: {String(momoProvider || '').toUpperCase()} {momoPhone}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      <span className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[10px] font-bold">
                        {tx.type}
                      </span>
                    </td>
                    <td
                      className={`py-4 px-4 font-black ${
                        isCredit ? 'text-green-400' : 'text-amber-300'
                      }`}
                    >
                      {isCredit ? '+' : '-'} GH₵ {tx.amountGhs.toFixed(2)}
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            tx.status === 'COMPLETED'
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : tx.status === 'PENDING'
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                              : 'bg-red-500/10 text-red-400 border-red-500/30'
                          }`}
                        >
                          {tx.status}
                        </span>
                        {tx.type === 'WITHDRAWAL' && tx.status === 'PENDING' && (
                          <button
                            disabled={busyId === tx.id}
                            onClick={() => handleMarkWithdrawalPaid(tx)}
                            className="px-3 py-1 rounded-lg bg-emerald-400 text-black font-black text-[10px] uppercase hover:bg-emerald-300 disabled:opacity-50 cursor-pointer"
                          >
                            {busyId === tx.id ? 'Saving...' : 'Mark Paid ✓'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
