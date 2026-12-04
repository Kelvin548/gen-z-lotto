'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

interface DepositItem {
  id: string;
  reference: string;
  provider: string;
  amountMinor: number;
  status: string;
  createdAt: string;
}

const PRESET_AMOUNTS = [1, 2, 10, 50, 100];

export default function CustomerWalletPage() {
  const [balanceMinor, setBalanceMinor] = useState<number>(0);
  const [deposits, setDeposits] = useState<DepositItem[]>([]);
  const [topUpAmount, setTopUpAmount] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [isUnauthorized, setIsUnauthorized] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const loadWallet = useCallback(async () => {
    try {
      const res = await fetch('/api/wallet', { cache: 'no-store' });
      if (res.status === 401) {
        setIsUnauthorized(true);
        return;
      }
      const data = await res.json();
      if (res.ok && data.success) {
        setIsUnauthorized(false);
        setBalanceMinor(Number(data.wallet?.availableBalanceMinor ?? 0));
        setDeposits(Array.isArray(data.deposits) ? data.deposits : []);
      }
    } catch (err) {
      console.error('Failed to load wallet:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get('reference') || params.get('trxref');

    const init = async () => {
      if (reference) {
        setIsVerifying(true);
        setStatusMessage({
          type: 'info',
          text: `Verifying Paystack payment (${reference})...`,
        });

        try {
          const res = await fetch('/api/wallet/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reference }),
          });
          const data = await res.json();

          if (res.ok && data.success) {
            const creditedGhs = (Number(data.amountMinor || 0) / 100).toFixed(2);
            setStatusMessage({
              type: 'success',
              text: data.alreadyProcessed
                ? `Payment ${reference} (GH₵ ${creditedGhs}) is already credited to your wallet.`
                : `Success! GH₵ ${creditedGhs} has been credited to your wallet.`,
            });
          } else {
            setStatusMessage({
              type: 'error',
              text:
                data?.errors?.[0] ||
                'Could not verify Paystack payment yet. If debited, webhook confirmation will update your balance.',
            });
          }
        } catch {
          setStatusMessage({
            type: 'error',
            text: 'Network error while verifying payment.',
          });
        } finally {
          setIsVerifying(false);
          window.history.replaceState({}, '', '/customer/wallet');
        }
      }

      await loadWallet();
    };

    init();
  }, [loadWallet]);

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    const parsedGhs = parseFloat(topUpAmount);
    if (isNaN(parsedGhs) || parsedGhs < 1) {
      setStatusMessage({
        type: 'error',
        text: 'Please enter a valid amount of at least GH₵ 1.00.',
      });
      return;
    }

    const amountMinor = Math.round(parsedGhs * 100);
    setIsSubmitting(true);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `DEP-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const res = await fetch('/api/wallet/deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountMinor, idempotencyKey }),
      });

      if (res.status === 401) {
        setIsUnauthorized(true);
        setStatusMessage({
          type: 'error',
          text: 'Please sign in before funding your wallet.',
        });
        return;
      }

      const data = await res.json();

      if (!res.ok || !data.success || !data.authorizationUrl) {
        setStatusMessage({
          type: 'error',
          text:
            data?.errors?.[0] ||
            'Unable to start Paystack checkout. Please try again.',
        });
        return;
      }

      window.location.href = data.authorizationUrl;
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Network error starting Paystack checkout.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const formattedBalance = (balanceMinor / 100).toFixed(2);

  return (
    <div className="space-y-6 relative z-10 max-w-4xl mx-auto">
      <div>
        <h2 className="text-3xl font-black tracking-tight text-white mb-1">My Wallet</h2>
        <p className="text-xs text-zinc-400">
          Manage your account balance and fund your gameplay securely via Paystack.
        </p>
      </div>

      {statusMessage && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-bold ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : statusMessage.type === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {isUnauthorized ? (
        <div className="bg-zinc-950/80 backdrop-blur-xl border border-amber-500/30 rounded-3xl p-8 text-center space-y-4">
          <p className="text-sm font-bold text-white">
            Sign in to view your wallet balance and deposit funds.
          </p>
          <Link
            href="/auth/login?from=/customer/wallet"
            className="inline-block rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 px-6 py-3 font-black text-black text-xs uppercase tracking-wider"
          >
            Sign In
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-zinc-950/80 backdrop-blur-xl border border-amber-500/40 rounded-3xl p-6 shadow-xl space-y-4">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                Current Balance
              </span>
              <div className="text-4xl font-black text-white">
                {isLoading ? 'Loading...' : `GH₵ ${formattedBalance}`}
              </div>
              <p className="text-[11px] text-zinc-400">
                Available for instant stake placements and withdrawals.
              </p>
            </div>

            <div className="bg-zinc-950/80 backdrop-blur-xl border border-zinc-800 rounded-3xl p-6 shadow-xl space-y-4">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                Fund Wallet (Paystack)
              </span>

              <div className="flex flex-wrap gap-2">
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setTopUpAmount(String(amt))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      topUpAmount === String(amt)
                        ? 'bg-amber-400 text-black border-amber-400'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-amber-500/40'
                    }`}
                  >
                    GH₵ {amt}
                  </button>
                ))}
              </div>

              <form onSubmit={handleTopUp} className="space-y-3">
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-400">
                    GH₵
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    placeholder="Enter amount (min GH₵ 1)..."
                    value={topUpAmount}
                    onChange={(e) => setTopUpAmount(e.target.value)}
                    className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 py-3 pl-14 pr-4 text-white text-xs font-bold focus:outline-none focus:border-amber-400 transition-all"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting || isVerifying}
                  className="w-full rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 py-3.5 font-black text-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 hover:opacity-95 disabled:opacity-50 transition-all"
                >
                  {isSubmitting
                    ? 'Redirecting to Paystack...'
                    : isVerifying
                    ? 'Verifying Payment...'
                    : 'Proceed to Paystack Checkout'}
                </button>
              </form>
            </div>
          </div>

          <div className="bg-zinc-950/80 backdrop-blur-xl border border-zinc-800 rounded-3xl p-6 shadow-xl space-y-4">
            <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest">
              Recent Deposits
            </h3>
            {deposits.length === 0 ? (
              <p className="text-xs text-zinc-500">No deposits recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {deposits.map((dep) => (
                  <div
                    key={dep.id}
                    className="flex items-center justify-between rounded-2xl bg-zinc-900/70 border border-zinc-800/80 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-white">
                        {dep.reference}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {dep.provider} • {new Date(dep.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-black text-amber-400">
                        GH₵ {(dep.amountMinor / 100).toFixed(2)}
                      </div>
                      <div
                        className={`text-[10px] font-bold uppercase ${
                          dep.status === 'COMPLETED'
                            ? 'text-emerald-400'
                            : dep.status === 'FAILED'
                            ? 'text-red-400'
                            : 'text-zinc-400'
                        }`}
                      >
                        {dep.status}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
