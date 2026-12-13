'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

interface WalletTransactionItem {
  id: string;
  reference: string;
  type: string;
  status: string;
  amountMinor: number;
  currency: string;
  paymentProvider: string | null;
  metadata: Record<string, any> | null;
  createdAt: string;
}

interface WinNotificationItem {
  ticketId: string;
  bookingCode: string;
  drawName: string;
  wonAmountGhs: number;
  payoutTransferred: boolean;
  winnerMessage: string | null;
  createdAt: string;
}

interface LossNotificationItem {
  ticketId: string;
  bookingCode: string;
  drawName: string;
  winnerMessage: string;
  createdAt: string;
}

const PRESET_AMOUNTS = [1, 2, 10, 50, 100];

function formatTransactionLabel(tx: WalletTransactionItem): {
  title: string;
  isCredit: boolean;
  subtitle: string;
} {
  const meta = tx.metadata || {};
  switch (tx.type) {
    case 'DEPOSIT':
      return {
        title: 'Wallet Upload / Deposit',
        isCredit: true,
        subtitle: tx.paymentProvider || 'PAYSTACK',
      };
    case 'WITHDRAWAL':
      return {
        title: 'Mobile Money Withdrawal',
        isCredit: false,
        subtitle: meta.momoPhone
          ? `${String(meta.momoProvider || 'MoMo').toUpperCase()} • ${meta.momoPhone}`
          : tx.paymentProvider || 'MOMO',
      };
    case 'BET_STAKE':
      return {
        title: `Bet Stake${meta.bookingCode ? ` (${meta.bookingCode})` : ''}`,
        isCredit: false,
        subtitle: meta.drawName
          ? `${meta.drawName}${meta.gameType ? ` • ${meta.gameType}` : ''}`
          : tx.paymentProvider || 'WALLET',
      };
    case 'WINNING_CREDIT':
      return {
        title: `Winning Payout${meta.bookingCode ? ` (${meta.bookingCode})` : ''}`,
        isCredit: true,
        subtitle: meta.momoPhone
          ? `${String(meta.momoProvider || 'MoMo').toUpperCase()} • ${meta.momoPhone}`
          : tx.paymentProvider || 'WINNING',
      };
    default:
      return {
        title: tx.type,
        isCredit: false,
        subtitle: tx.paymentProvider || 'WALLET',
      };
  }
}

export default function CustomerWalletPage() {
  const [balanceMinor, setBalanceMinor] = useState<number>(0);
  const [transactions, setTransactions] = useState<WalletTransactionItem[]>([]);
  const [winNotifications, setWinNotifications] = useState<WinNotificationItem[]>([]);
  const [lossNotifications, setLossNotifications] = useState<LossNotificationItem[]>([]);
  const [showAllWinNotifications, setShowAllWinNotifications] = useState<boolean>(false);
  const [showAllLossNotifications, setShowAllLossNotifications] = useState<boolean>(false);
  const [showAllTransactions, setShowAllTransactions] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'deposit' | 'withdraw'>('deposit');

  // Deposit state
  const [topUpAmount, setTopUpAmount] = useState<string>('');
  const [isSubmittingDeposit, setIsSubmittingDeposit] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);

  // Withdraw state
  const [withdrawAmount, setWithdrawAmount] = useState<string>('');
  const [withdrawPhone, setWithdrawPhone] = useState<string>('');
  const [withdrawProvider, setWithdrawProvider] = useState<string>('MTN');
  const [withdrawPin, setWithdrawPin] = useState<string>('');
  const [isSubmittingWithdraw, setIsSubmittingWithdraw] = useState<boolean>(false);

  // Wallet PIN security state
  const [hasPin, setHasPin] = useState<boolean>(false);
  const [showPinSetup, setShowPinSetup] = useState<boolean>(false);
  const [newPin, setNewPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [accountPassword, setAccountPassword] = useState<string>('');
  const [isSavingPin, setIsSavingPin] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(true);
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
        setHasPin(Boolean(data.wallet?.hasPin));
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
        setWinNotifications(
          Array.isArray(data.winningNotifications) ? data.winningNotifications : []
        );
        setLossNotifications(
          Array.isArray(data.lossNotifications) ? data.lossNotifications : []
        );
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
                : `Success! GH₵ ${creditedGhs} has been uploaded to your wallet.`,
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
        text: 'Please enter a valid deposit amount of at least GH₵ 1.00.',
      });
      return;
    }

    const amountMinor = Math.round(parsedGhs * 100);
    setIsSubmittingDeposit(true);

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
      setIsSubmittingDeposit(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    const parsedGhs = parseFloat(withdrawAmount);
    if (isNaN(parsedGhs) || parsedGhs < 1) {
      setStatusMessage({
        type: 'error',
        text: 'Minimum withdrawal is GH₵ 1.00.',
      });
      return;
    }

    const amountMinor = Math.round(parsedGhs * 100);
    if (amountMinor > balanceMinor) {
      setStatusMessage({
        type: 'error',
        text: `Insufficient wallet balance. Available: GH₵ ${(balanceMinor / 100).toFixed(2)}.`,
      });
      return;
    }

    if (!withdrawPhone.trim()) {
      setStatusMessage({
        type: 'error',
        text: 'Enter the Mobile Money number to withdraw to.',
      });
      return;
    }

    if (!hasPin) {
      setShowPinSetup(true);
      setStatusMessage({
        type: 'error',
        text: 'Please create a 4 to 6 digit Wallet PIN first before withdrawing.',
      });
      return;
    }

    if (!/^\d{4,6}$/.test(withdrawPin.trim())) {
      setStatusMessage({
        type: 'error',
        text: 'Enter your 4 to 6 digit Wallet PIN to authorize this withdrawal.',
      });
      return;
    }

    setIsSubmittingWithdraw(true);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `WD-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const res = await fetch('/api/wallet/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountMinor,
          pin: withdrawPin.trim(),
          momoPhone: withdrawPhone.trim(),
          momoProvider: withdrawProvider,
          idempotencyKey,
        }),
      });

      if (res.status === 401) {
        setIsUnauthorized(true);
        setStatusMessage({
          type: 'error',
          text: 'Please sign in before withdrawing funds.',
        });
        return;
      }

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data?.code === 'PIN_NOT_SET') {
          setShowPinSetup(true);
        }
        setStatusMessage({
          type: 'error',
          text: data?.errors?.[0] || 'Failed to process withdrawal.',
        });
        return;
      }

      if (typeof data.wallet?.availableBalanceMinor === 'number') {
        setBalanceMinor(data.wallet.availableBalanceMinor);
      }
      setWithdrawAmount('');
      setWithdrawPin('');
      setStatusMessage({
        type: 'success',
        text: data.message || 'Withdrawal request submitted successfully!',
      });
      await loadWallet();
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Network error while submitting withdrawal.',
      });
    } finally {
      setIsSubmittingWithdraw(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (!/^\d{4,6}$/.test(newPin.trim())) {
      setStatusMessage({
        type: 'error',
        text: 'Wallet PIN must be 4 to 6 digits (numbers only).',
      });
      return;
    }

    if (newPin.trim() !== confirmPin.trim()) {
      setStatusMessage({
        type: 'error',
        text: 'Wallet PINs do not match.',
      });
      return;
    }

    if (!accountPassword) {
      setStatusMessage({
        type: 'error',
        text: 'Enter your account password to save your Wallet PIN.',
      });
      return;
    }

    setIsSavingPin(true);
    try {
      const res = await fetch('/api/wallet/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: newPin.trim(),
          accountPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMessage({
          type: 'error',
          text: data?.errors?.[0] || 'Could not save Wallet PIN.',
        });
        return;
      }

      setHasPin(true);
      setShowPinSetup(false);
      setNewPin('');
      setConfirmPin('');
      setAccountPassword('');
      setStatusMessage({
        type: 'success',
        text: data.message || 'Wallet PIN saved securely!',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Network error saving Wallet PIN.',
      });
    } finally {
      setIsSavingPin(false);
    }
  };

  const formattedBalance = (balanceMinor / 100).toFixed(2);
  const balanceGhs = balanceMinor / 100;

  return (
    <div className="space-y-6 relative z-10 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-black tracking-tight text-white mb-1">My Wallet</h2>
          <p className="text-xs text-zinc-400">
            Upload funds, stake bets instantly from your balance, and withdraw to Mobile Money.
          </p>
        </div>
        <Link
          href="/customer/play"
          className="inline-flex items-center justify-center px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 text-black font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 hover:opacity-95 transition"
        >
          ⚡ Stake Bets Using Wallet →
        </Link>
      </div>

      {statusMessage && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-bold ${
            statusMessage.type === 'success'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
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
            Sign in to view your wallet balance, upload funds, or withdraw.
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
            <div className="bg-zinc-950/80 backdrop-blur-xl border border-amber-500/40 rounded-3xl p-6 shadow-xl flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                    Available Balance
                  </span>
                  <button
                    type="button"
                    onClick={loadWallet}
                    className="text-[11px] font-bold text-zinc-400 hover:text-amber-400 cursor-pointer"
                  >
                    ↻ Refresh
                  </button>
                </div>
                <div className="text-4xl font-black text-white">
                  {isLoading ? 'Loading...' : `GH₵ ${formattedBalance}`}
                </div>
                <p className="text-[11px] text-zinc-400">
                  Ready for instant 5/90 bet staking in the Play Arena or Mobile Money withdrawals.
                </p>

                <div className="flex items-center justify-between pt-2">
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                      hasPin
                        ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    {hasPin ? '🔒 Withdrawal PIN Active' : '⚠️ Set Wallet PIN to Withdraw'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPinSetup((prev) => !prev)}
                    className="text-[11px] font-black text-amber-400 hover:underline cursor-pointer"
                  >
                    {showPinSetup ? 'Close PIN Setup' : hasPin ? 'Change PIN' : 'Create PIN'}
                  </button>
                </div>

                {showPinSetup && (
                  <form
                    onSubmit={handleSavePin}
                    className="mt-2 p-4 rounded-2xl bg-zinc-900/90 border border-amber-500/30 space-y-2.5"
                  >
                    <div className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                      {hasPin ? 'Update Wallet Security PIN' : 'Create Wallet Security PIN'}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="4-6 digit PIN"
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-amber-400"
                      />
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Confirm PIN"
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <input
                      type="password"
                      placeholder="Your Account Password (required)"
                      value={accountPassword}
                      onChange={(e) => setAccountPassword(e.target.value)}
                      className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      disabled={isSavingPin}
                      className="w-full py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                    >
                      {isSavingPin ? 'Saving PIN...' : 'Save Wallet PIN'}
                    </button>
                  </form>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-zinc-900">
                <button
                  type="button"
                  onClick={() => setActiveTab('deposit')}
                  className={`py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer ${
                    activeTab === 'deposit'
                      ? 'bg-amber-400 text-black'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-300 hover:border-amber-500/40'
                  }`}
                >
                  Upload Money
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('withdraw')}
                  className={`py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer ${
                    activeTab === 'withdraw'
                      ? 'bg-amber-400 text-black'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-300 hover:border-amber-500/40'
                  }`}
                >
                  Withdraw
                </button>
              </div>
            </div>

            <div className="bg-zinc-950/80 backdrop-blur-xl border border-zinc-800 rounded-3xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                  {activeTab === 'deposit'
                    ? 'Upload Funds to Wallet (Paystack)'
                    : 'Withdraw to Mobile Money'}
                </span>
              </div>

              {activeTab === 'deposit' ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {PRESET_AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopUpAmount(String(amt))}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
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
                      disabled={isSubmittingDeposit || isVerifying}
                      className="w-full rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 py-3.5 font-black text-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 hover:opacity-95 disabled:opacity-50 transition-all cursor-pointer"
                    >
                      {isSubmittingDeposit
                        ? 'Redirecting to Paystack...'
                        : isVerifying
                        ? 'Verifying Payment...'
                        : 'Upload Funds via Paystack →'}
                    </button>
                  </form>
                </>
              ) : (
                <form onSubmit={handleWithdraw} className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'MTN', label: 'MTN MoMo' },
                      { id: 'Telecel', label: 'Telecel' },
                      { id: 'AT', label: 'AT Money' },
                    ].map((prov) => (
                      <button
                        key={prov.id}
                        type="button"
                        onClick={() => setWithdrawProvider(prov.id)}
                        className={`py-2 rounded-xl text-[11px] font-black border transition cursor-pointer ${
                          withdrawProvider === prov.id
                            ? 'bg-amber-400 text-black border-amber-400'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-amber-500/40'
                        }`}
                      >
                        {prov.label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="tel"
                    placeholder="MoMo Number (e.g. 054XXXXXXX)"
                    value={withdrawPhone}
                    onChange={(e) => setWithdrawPhone(e.target.value)}
                    className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 py-3 px-4 text-white text-xs font-bold focus:outline-none focus:border-amber-400 transition-all"
                  />

                  <div className="space-y-2">
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-400">
                        GH₵
                      </span>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        max={balanceGhs > 0 ? balanceGhs : undefined}
                        placeholder="Amount to withdraw..."
                        value={withdrawAmount}
                        onChange={(e) => setWithdrawAmount(e.target.value)}
                        className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 py-3 pl-14 pr-4 text-white text-xs font-bold focus:outline-none focus:border-amber-400 transition-all"
                      />
                    </div>
                    {balanceGhs >= 1 && (
                      <div className="flex gap-2">
                        {[
                          { label: '25%', val: (balanceGhs * 0.25).toFixed(2) },
                          { label: '50%', val: (balanceGhs * 0.5).toFixed(2) },
                          { label: 'Max', val: balanceGhs.toFixed(2) },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setWithdrawAmount(preset.val)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-300 hover:border-amber-400/50 cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {!hasPin ? (
                    <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-2">
                      <p className="font-bold">
                        Create a 4–6 digit Wallet PIN first to protect your withdrawals.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowPinSetup(true)}
                        className="px-4 py-2 rounded-xl bg-amber-400 text-black font-black text-[11px] uppercase cursor-pointer"
                      >
                        Create Wallet PIN →
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                        Wallet PIN (Required)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Enter 4-6 digit Wallet PIN"
                        value={withdrawPin}
                        onChange={(e) => setWithdrawPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 py-3 px-4 text-white text-xs font-bold tracking-widest focus:outline-none focus:border-amber-400 transition-all"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmittingWithdraw || balanceMinor < 100 || !hasPin}
                    className="w-full rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 hover:opacity-95 py-3.5 font-black text-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 disabled:opacity-50 transition-all cursor-pointer"
                  >
                    {isSubmittingWithdraw
                      ? 'Processing Withdrawal...'
                      : 'Withdraw to Mobile Money →'}
                  </button>
                </form>
              )}
            </div>
          </div>

          {winNotifications.length > 0 && (
            <div className="rounded-3xl bg-gradient-to-r from-emerald-950/85 via-emerald-900/35 to-zinc-950 border border-emerald-400/55 p-5 shadow-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black uppercase tracking-widest mb-1">
                    WIN NOTIFICATION
                  </span>
                  <h3 className="text-lg font-black text-emerald-400">
                    Congratulations! You Won GH₵{' '}
                    {winNotifications
                      .reduce((sum, w) => sum + Number(w.wonAmountGhs || 0), 0)
                      .toFixed(2)}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {winNotifications.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setShowAllWinNotifications((prev) => !prev)}
                      className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-amber-400/40 text-amber-300 font-black text-xs uppercase tracking-wider hover:bg-zinc-800 transition cursor-pointer"
                    >
                      {showAllWinNotifications
                        ? 'Minimize'
                        : `View All (${winNotifications.length})`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('withdraw')}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-xs uppercase tracking-wider hover:opacity-95 transition cursor-pointer"
                  >
                    Cash Out / Withdraw →
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {(showAllWinNotifications
                  ? winNotifications
                  : winNotifications.slice(0, 2)
                ).map((wn) => (
                  <div
                    key={wn.ticketId}
                    className="rounded-xl bg-black/40 border border-emerald-500/35 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-white">
                        <span className="font-mono text-yellow-400 mr-2">{wn.bookingCode}</span>
                        <span>{wn.drawName}</span>
                      </div>
                      <p className="text-emerald-300 text-[11px]">
                        {wn.winnerMessage ||
                          `Ticket ${wn.bookingCode} (${wn.drawName}) WON GH₵ ${Number(
                            wn.wonAmountGhs || 0
                          ).toFixed(2)}.`}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-black">
                      {wn.payoutTransferred
                        ? `Credited GH₵ ${Number(wn.wonAmountGhs || 0).toFixed(2)} ✓`
                        : `WON GH₵ ${Number(wn.wonAmountGhs || 0).toFixed(2)}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {lossNotifications.length > 0 && (
            <div className="rounded-3xl bg-zinc-950/90 border border-amber-500/35 p-4 shadow-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                  💬 DRAW RESULT UPDATE ({lossNotifications.length})
                </span>
                {lossNotifications.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setShowAllLossNotifications((prev) => !prev)}
                    className="px-3 py-1 rounded-xl bg-zinc-900 border border-amber-500/30 text-amber-300 font-black text-[11px] uppercase tracking-wider hover:bg-zinc-800 transition cursor-pointer"
                  >
                    {showAllLossNotifications
                      ? 'Minimize'
                      : `View All (${lossNotifications.length})`}
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {(showAllLossNotifications
                  ? lossNotifications
                  : lossNotifications.slice(0, 2)
                ).map((ln) => (
                  <div
                    key={ln.ticketId}
                    className="rounded-xl bg-black/40 border border-amber-500/25 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-bold text-amber-300 mr-2">{ln.bookingCode}</span>
                      <span className="text-zinc-300 font-semibold mr-2">({ln.drawName})</span>
                      <p className="text-amber-100 mt-0.5">{ln.winnerMessage}</p>
                    </div>
                    <Link
                      href="/customer/play"
                      className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-black text-[11px] uppercase hover:bg-amber-300 transition"
                    >
                      Play Next Draw →
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-zinc-950/80 backdrop-blur-xl border border-zinc-800 rounded-3xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                Wallet Activity &amp; Transactions
              </h3>
              {transactions.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllTransactions((prev) => !prev)}
                  className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-amber-500/30 text-amber-300 text-[11px] font-black uppercase tracking-wider hover:bg-zinc-800 transition cursor-pointer"
                >
                  {showAllTransactions
                    ? 'Minimize (Show 5)'
                    : `View All (${transactions.length})`}
                </button>
              )}
            </div>
            {transactions.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No wallet transactions recorded yet. Upload funds to get started.
              </p>
            ) : (
              <div className="space-y-2">
                {(showAllTransactions ? transactions : transactions.slice(0, 5)).map((tx) => {
                  const info = formatTransactionLabel(tx);
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between rounded-2xl bg-zinc-900/70 border border-zinc-800/80 px-4 py-3 text-xs gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{info.title}</div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {info.subtitle} • {new Date(tx.createdAt).toLocaleString()}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 truncate">
                          {tx.reference}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-black ${
                            info.isCredit ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {info.isCredit ? '+' : '-'}GH₵ {(tx.amountMinor / 100).toFixed(2)}
                        </div>
                        <div
                          className={`text-[10px] font-bold uppercase ${
                            tx.status === 'COMPLETED'
                              ? 'text-emerald-400'
                              : tx.status === 'PENDING'
                              ? 'text-amber-300'
                              : tx.status === 'FAILED'
                              ? 'text-red-400'
                              : 'text-zinc-400'
                          }`}
                        >
                          {tx.status}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
