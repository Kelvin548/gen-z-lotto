'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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
  wonAmountGhs: number;
  matchedNumbers: number[];
  winnerNotified: boolean;
  winnerMessage: string | null;
  payoutTransferred: boolean;
  payoutReference: string | null;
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

function toWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 10) {
    return `233${digits.slice(1)}`;
  }
  return digits;
}

const PAGE_SIZE = 10;

const LOSS_ENCOURAGEMENT_MESSAGES = [
  'Sorry, you lost this draw. Better luck next time!',
  'Sorry, you lost. You were so close! Keep playing — your big win is coming!',
  "Not a win this time, but don't give up! Wishing you the very best in the next draw!",
  'Tough luck this round! Stay positive and try your lucky numbers again next draw!',
];

export default function AdminAllTicketsPage() {
  const [tickets, setTickets] = useState<AdminTicketItem[]>([]);
  const [todayKey, setTodayKey] = useState(() => new Date().toISOString().slice(0, 10));
  const [yesterdayKey, setYesterdayKey] = useState(() =>
    new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [rangeTab, setRangeTab] = useState<'today' | 'yesterday' | 'all' | 'winners'>('all');
  const [hideOlderHistory, setHideOlderHistory] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [markWinTicket, setMarkWinTicket] = useState<AdminTicketItem | null>(null);
  const [markWinOutcome, setMarkWinOutcome] = useState<'WON' | 'LOST'>('WON');
  const [markWinAmount, setMarkWinAmount] = useState('');
  const [markWinPayoutMode, setMarkWinPayoutMode] = useState<'paystack' | 'wallet' | 'none'>('paystack');
  const [markWinSenderPhone, setMarkWinSenderPhone] = useState('');
  const [markWinSenderProvider, setMarkWinSenderProvider] = useState('MTN');
  const [markWinRecipientPhone, setMarkWinRecipientPhone] = useState('');
  const [markWinRecipientProvider, setMarkWinRecipientProvider] = useState('MTN');
  const [markWinLossMessage, setMarkWinLossMessage] = useState(LOSS_ENCOURAGEMENT_MESSAGES[0]);
  const [markWinSubmitting, setMarkWinSubmitting] = useState(false);
  const [markWinError, setMarkWinError] = useState('');

  const [walletPayTicket, setWalletPayTicket] = useState<AdminTicketItem | null>(null);
  const [walletPayAmount, setWalletPayAmount] = useState('');
  const [walletPaySubmitting, setWalletPaySubmitting] = useState(false);
  const [walletPayError, setWalletPayError] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadTickets = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (dateFilter) {
        params.set('date', dateFilter);
      } else {
        params.set('range', rangeTab === 'winners' ? 'all' : rangeTab);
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
    setBusyTicketId(ticketId);
    try {
      const res = await fetch(`/api/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setActionBanner({
          type: 'error',
          text: data?.errors?.[0] || 'Failed to confirm ticket.',
        });
        return;
      }
      setTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, adminConfirmed: true } : t))
      );
      setActionBanner({
        type: 'success',
        text: `Ticket ${bookingCode} marked as staked/confirmed!`,
      });
    } catch {
      setActionBanner({ type: 'error', text: 'Network error confirming ticket.' });
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleNotifyWinner = async (ticket: AdminTicketItem) => {
    setBusyTicketId(ticket.id);
    try {
      const res = await fetch(`/api/admin/tickets/${ticket.id}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionBanner({
          type: 'error',
          text: data?.errors?.[0] || 'Failed to notify winning player.',
        });
        return;
      }
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                winnerNotified: true,
                winnerMessage: data.winnerMessage || t.winnerMessage,
              }
            : t
        )
      );
      setActionBanner({
        type: 'success',
        text: `Winner notification sent for ${ticket.bookingCode} (${ticket.momoPhone || ticket.customerPhone})! Player sees it in their account immediately.`,
      });
    } catch {
      setActionBanner({ type: 'error', text: 'Network error sending winner notification.' });
    } finally {
      setBusyTicketId(null);
    }
  };

  const handlePayWinner = async (
    ticket: AdminTicketItem,
    mode: 'wallet' | 'paystack' | 'manual'
  ) => {
    const recipientPhone = ticket.momoPhone || ticket.customerPhone;
    const providerLabel = (ticket.momoProvider || 'MTN').toUpperCase();
    const confirmText =
      mode === 'wallet'
        ? `Credit GH₵ ${ticket.wonAmountGhs.toFixed(2)} directly into ${ticket.customerPhone}'s Gen Z Lotto Wallet for ${ticket.bookingCode}?`
        : mode === 'paystack'
        ? `Transfer GH₵ ${ticket.wonAmountGhs.toFixed(2)} via Paystack MoMo to ${recipientPhone} (${providerLabel}) for ${ticket.bookingCode}?`
        : `Mark GH₵ ${ticket.wonAmountGhs.toFixed(2)} as manually transferred via MoMo to ${recipientPhone} (${providerLabel}) for ${ticket.bookingCode}?`;

    if (!confirm(confirmText)) return;

    setBusyTicketId(ticket.id);
    try {
      const res = await fetch(`/api/admin/tickets/${ticket.id}/payout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          momoPhone: recipientPhone,
          momoProvider: ticket.momoProvider || 'MTN',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionBanner({
          type: 'error',
          text: data?.errors?.[0] || 'Failed to process MoMo payout.',
        });
        return;
      }
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                payoutTransferred: true,
                payoutReference: data.payoutReference,
                winnerNotified: true,
                winnerMessage: data.winnerMessage || t.winnerMessage,
              }
            : t
        )
      );
      setActionBanner({
        type: 'success',
        text: `Payout of GH₵ ${Number(data.amountGhs || ticket.wonAmountGhs).toFixed(
          2
        )} to ${data.momoPhone} (${data.payoutReference}) recorded & player notified!`,
      });
    } catch {
      setActionBanner({ type: 'error', text: 'Network error processing payout.' });
    } finally {
      setBusyTicketId(null);
    }
  };

  const openMarkWinnerModal = (ticket: AdminTicketItem) => {
    const defaultAmt =
      ticket.wonAmountGhs > 0
        ? ticket.wonAmountGhs
        : ticket.minWinGhs > 0
        ? ticket.minWinGhs
        : 0;
    setMarkWinTicket(ticket);
    setMarkWinOutcome('WON');
    setMarkWinAmount(defaultAmt > 0 ? defaultAmt.toFixed(2) : '');
    setMarkWinPayoutMode('paystack');
    setMarkWinSenderPhone('0544893582');
    setMarkWinSenderProvider('MTN');
    setMarkWinRecipientPhone(ticket.momoPhone || ticket.customerPhone || '');
    setMarkWinRecipientProvider((ticket.momoProvider || 'MTN').toUpperCase());
    setMarkWinLossMessage(LOSS_ENCOURAGEMENT_MESSAGES[0]);
    setMarkWinError('');
  };

  const openWalletPayModal = (ticket: AdminTicketItem) => {
    const defaultAmt =
      ticket.wonAmountGhs > 0
        ? ticket.wonAmountGhs
        : ticket.minWinGhs > 0
        ? ticket.minWinGhs
        : 0;
    setWalletPayTicket(ticket);
    setWalletPayAmount(defaultAmt > 0 ? defaultAmt.toFixed(2) : '');
    setWalletPayError('');
  };

  const handleConfirmWalletPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletPayTicket) return;
    setWalletPayError('');

    const parsedAmount = Number(walletPayAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setWalletPayError('Please enter a valid payout amount greater than GH₵ 0.00.');
      return;
    }

    setWalletPaySubmitting(true);
    try {
      const res = await fetch(`/api/admin/tickets/${walletPayTicket.id}/payout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'wallet',
          amountGhs: parsedAmount,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWalletPayError(data?.errors?.[0] || `Failed to credit player wallet (HTTP ${res.status}).`);
        return;
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === walletPayTicket.id
            ? {
                ...t,
                wonAmountGhs: Number(data.amountGhs ?? parsedAmount),
                payoutTransferred: true,
                payoutReference: data.payoutReference,
                winnerNotified: true,
                winnerMessage: data.winnerMessage || t.winnerMessage,
              }
            : t
        )
      );
      setActionBanner({
        type: 'success',
        text: `Credited GH₵ ${Number(data.amountGhs ?? parsedAmount).toFixed(
          2
        )} directly into ${data.momoPhone || walletPayTicket.customerPhone}'s Wallet (${
          data.payoutReference
        })! Player can now stake or withdraw to MoMo.`,
      });
      setWalletPayTicket(null);
    } catch {
      setWalletPayError('Network error crediting player wallet.');
    } finally {
      setWalletPaySubmitting(false);
    }
  };

  const handleConfirmMarkWinner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markWinTicket) return;

    if (markWinOutcome === 'LOST') {
      setMarkWinSubmitting(true);
      try {
        const res = await fetch(`/api/admin/tickets/${markWinTicket.id}/win`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            outcome: 'LOST',
            message: markWinLossMessage.trim() || LOSS_ENCOURAGEMENT_MESSAGES[0],
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          setActionBanner({
            type: 'error',
            text: data?.errors?.[0] || 'Failed to mark ticket as lost.',
          });
          return;
        }

        setTickets((prev) =>
          prev.map((t) =>
            t.id === markWinTicket.id
              ? {
                  ...t,
                  status: 'LOST',
                  wonAmountGhs: 0,
                  winnerNotified: true,
                  winnerMessage: data.winnerMessage || markWinLossMessage,
                }
              : t
          )
        );
        setActionBanner({
          type: 'success',
          text: `Ticket ${markWinTicket.bookingCode} marked as Not Won and encouragement notification sent to ${markWinTicket.customerPhone}.`,
        });
        setMarkWinTicket(null);
      } catch {
        setActionBanner({
          type: 'error',
          text: 'Network error updating ticket result.',
        });
      } finally {
        setMarkWinSubmitting(false);
      }
      return;
    }

    const parsedAmount = Number(markWinAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setActionBanner({
        type: 'error',
        text: 'Please enter a valid winning payout amount greater than GH₵ 0.00.',
      });
      return;
    }

    if (markWinPayoutMode !== 'none' && !markWinRecipientPhone.trim()) {
      setActionBanner({
        type: 'error',
        text: 'Please enter the winner phone / MoMo number to send the payout to.',
      });
      return;
    }

    setMarkWinSubmitting(true);
    try {
      const res = await fetch(`/api/admin/tickets/${markWinTicket.id}/win`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wonAmountGhs: parsedAmount,
          payoutMode: markWinPayoutMode,
          senderPhone: markWinSenderPhone.trim(),
          senderProvider: markWinSenderProvider,
          recipientPhone: markWinRecipientPhone.trim(),
          recipientProvider: markWinRecipientProvider,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setMarkWinError(data?.errors?.[0] || `Failed to mark ticket as winner (HTTP ${res.status}).`);
        return;
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === markWinTicket.id
            ? {
                ...t,
                status: 'WON',
                wonAmountGhs: Number(data.wonAmountGhs ?? parsedAmount),
                winnerNotified: true,
                winnerMessage: data.winnerMessage || t.winnerMessage,
                payoutTransferred: Boolean(data.payoutTransferred),
                payoutReference: data.payoutReference || t.payoutReference,
              }
            : t
        )
      );

      setActionBanner({
        type: 'success',
        text:
          markWinPayoutMode === 'paystack'
            ? `Real MoMo Payout: GH₵ ${parsedAmount.toFixed(2)} deducted from ${
                data.senderPhone || markWinSenderPhone || 'Paystack Balance'
              } (${markWinSenderProvider}) → sent to ${
                data.recipientPhone || markWinRecipientPhone
              } (${markWinRecipientProvider}) • Ref: ${data.payoutReference} • Winner notified!`
            : markWinPayoutMode === 'wallet'
            ? `Wallet Payout: GH₵ ${parsedAmount.toFixed(2)} from ${
                data.senderPhone || markWinSenderPhone || 'Admin'
              } → credited to ${
                data.recipientPhone || markWinRecipientPhone
              }'s Wallet • Ref: ${data.payoutReference} • Winner notified!`
            : `Ticket ${markWinTicket.bookingCode} marked as WINNER (GH₵ ${parsedAmount.toFixed(
                2
              )}) and player notified!`,
      });
      setMarkWinTicket(null);
    } catch {
      setActionBanner({
        type: 'error',
        text: 'Network error marking ticket as winner.',
      });
    } finally {
      setMarkWinSubmitting(false);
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
        setActionBanner({ type: 'error', text: 'Failed to delete ticket.' });
      }
    } catch {
      setActionBanner({ type: 'error', text: 'Network error deleting ticket.' });
    }
  };

  const wonTickets = useMemo(() => tickets.filter((t) => t.status === 'WON'), [tickets]);
  const pendingPayoutCount = useMemo(
    () => wonTickets.filter((t) => !t.payoutTransferred).length,
    [wonTickets]
  );
  const totalWonGhs = useMemo(
    () => wonTickets.reduce((sum, t) => sum + Number(t.wonAmountGhs || 0), 0),
    [wonTickets]
  );

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tickets.filter((t) => {
      if (rangeTab === 'winners' && t.status !== 'WON') {
        return false;
      }
      if (hideOlderHistory && rangeTab === 'all' && !dateFilter && !q) {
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

      {wonTickets.length > 0 && (
        <div className="relative z-10 rounded-3xl bg-gradient-to-r from-emerald-950/90 via-emerald-900/40 to-amber-950/60 border border-emerald-400/50 p-4 sm:p-5 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
              🏆 Winning Tickets Detected
            </div>
            <h3 className="text-base sm:text-lg font-black text-white">
              {wonTickets.length} Winner(s) • Total Payout GH₵ {totalWonGhs.toFixed(2)}
            </h3>
            <p className="text-xs text-emerald-200/80">
              {pendingPayoutCount > 0
                ? `${pendingPayoutCount} winning ticket(s) waiting for notification / MoMo transfer.`
                : 'All detected winning tickets have been paid out.'}
            </p>
          </div>
          <button
            onClick={() => {
              setRangeTab('winners');
              setDateFilter('');
              setVisibleLimit(PAGE_SIZE);
            }}
            className="px-5 py-2.5 rounded-xl bg-emerald-400 text-black font-black text-xs uppercase tracking-wider hover:bg-emerald-300 transition cursor-pointer shrink-0"
          >
            View Winners ({wonTickets.length}) →
          </button>
        </div>
      )}

      {actionBanner && (
        <div
          className={`relative z-10 rounded-2xl px-4 py-3 text-xs font-bold border flex items-center justify-between gap-3 ${
            actionBanner.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : 'bg-red-500/15 border-red-500/40 text-red-300'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            onClick={() => setActionBanner(null)}
            className="text-zinc-300 hover:text-white cursor-pointer font-black"
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 relative z-10">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'Recent & History' },
            { id: 'today', label: `Today (${todayKey})` },
            { id: 'yesterday', label: `Yesterday (${yesterdayKey})` },
            { id: 'winners', label: `🏆 Winners (${wonTickets.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setRangeTab(tab.id as 'today' | 'yesterday' | 'all' | 'winners');
                setDateFilter('');
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                rangeTab === tab.id && !dateFilter
                  ? tab.id === 'winners'
                    ? 'bg-emerald-400 text-black'
                    : 'bg-amber-400 text-black'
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
          <table className="w-full text-left border-collapse text-xs min-w-[1120px]">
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
                const isWinner = t.status === 'WON';
                const isBusy = busyTicketId === t.id;
                const waTargetPhone = toWhatsAppPhone(t.momoPhone || t.customerPhone);
                const waText = encodeURIComponent(
                  t.winnerMessage ||
                    `Congratulations! Your Gen Z Lotto ticket ${t.bookingCode} (${t.drawName}) WON GH₵ ${t.wonAmountGhs.toFixed(
                      2
                    )}!`
                );

                return (
                  <tr
                    key={t.id}
                    className={`transition ${
                      isWinner
                        ? 'bg-emerald-950/25 hover:bg-emerald-950/40'
                        : 'hover:bg-zinc-900/40'
                    }`}
                  >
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
                        {t.numbers.map((n, i) => {
                          const isMatched =
                            Array.isArray(t.matchedNumbers) &&
                            t.matchedNumbers.includes(n);
                          return (
                            <span
                              key={i}
                              className={`px-2 py-1 rounded-lg font-mono font-black border ${
                                isMatched
                                  ? 'bg-emerald-400/25 border-emerald-400 text-emerald-300 shadow'
                                  : 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                              }`}
                            >
                              {n < 10 ? `0${n}` : n}
                            </span>
                          );
                        })}
                      </div>
                      {Array.isArray(t.matchedNumbers) && t.matchedNumbers.length > 0 && (
                        <div className="text-[10px] text-emerald-400 font-bold mt-1">
                          Matched: {t.matchedNumbers.map((n) => (n < 10 ? `0${n}` : n)).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 font-black text-white">
                      GH₵ {t.totalStakeGhs.toFixed(2)}
                    </td>
                    <td className="py-3.5 px-3 font-black">
                      {isWinner ? (
                        <div>
                          <div className="text-emerald-300 text-sm">
                            WON GH₵ {t.wonAmountGhs.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-zinc-400 font-normal">
                            Min Win: GH₵ {t.minWinGhs.toFixed(2)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-emerald-400">
                          GH₵ {t.minWinGhs.toFixed(2)}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex flex-col gap-1 items-start">
                        {isWinner ? (
                          <span className="px-2.5 py-1 rounded-full font-black text-[10px] border bg-emerald-500/20 text-emerald-300 border-emerald-400/50">
                            🏆 WINNER
                          </span>
                        ) : t.status === 'LOST' ? (
                          <span className="px-2.5 py-1 rounded-full font-bold text-[10px] border bg-zinc-800 text-zinc-400 border-zinc-700">
                            Not Won
                          </span>
                        ) : null}
                        <span
                          className={`px-2.5 py-1 rounded-full font-bold text-[10px] border ${
                            t.adminConfirmed
                              ? 'bg-green-500/10 text-green-400 border-green-500/30'
                              : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                          }`}
                        >
                          {t.adminConfirmed ? 'Staked ✓' : 'Paid — Stake Now'}
                        </span>
                        {isWinner && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              t.payoutTransferred
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                : t.winnerNotified
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                                : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                            }`}
                          >
                            {t.payoutTransferred
                              ? 'MoMo Paid ✓'
                              : t.winnerNotified
                              ? 'Notified ✓ • Pay Pending'
                              : 'Action Needed'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="flex flex-col items-end gap-1.5">
                        <div className="flex items-center justify-end gap-2">
                          {!isWinner &&
                            t.status !== 'LOST' &&
                            t.status !== 'CANCELLED' &&
                            t.status !== 'REFUNDED' && (
                              <button
                                disabled={isBusy}
                                onClick={() => openMarkWinnerModal(t)}
                                className="px-3 py-1.5 rounded-xl bg-emerald-400 text-black font-black text-[11px] uppercase tracking-wider hover:bg-emerald-300 disabled:opacity-50 transition shadow cursor-pointer"
                              >
                                ⚖️ Set Result
                              </button>
                            )}

                          {t.status === 'LOST' && t.winnerNotified && (
                            <span className="text-[10px] font-bold text-zinc-400 bg-zinc-900 border border-zinc-700 px-2.5 py-1 rounded-xl">
                              Not Won • Notified ✓
                            </span>
                          )}

                          {!t.adminConfirmed ? (
                            <button
                              disabled={isBusy}
                              onClick={() => handleConfirmTransaction(t.id, t.bookingCode)}
                              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-[11px] uppercase tracking-wider hover:opacity-90 disabled:opacity-50 transition shadow cursor-pointer"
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

                        {isWinner && (
                          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                            {!t.winnerNotified ? (
                              <button
                                disabled={isBusy}
                                onClick={() => handleNotifyWinner(t)}
                                className="px-2.5 py-1 rounded-lg bg-sky-500 text-black font-black text-[10px] uppercase hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
                              >
                                🔔 Notify Winner
                              </button>
                            ) : (
                              <span className="px-2 py-1 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[10px] font-bold">
                                Notified ✓
                              </span>
                            )}

                            <Link
                              href={`/admin/chat?userId=${encodeURIComponent(
                                t.userId
                              )}&bookingCode=${encodeURIComponent(t.bookingCode)}`}
                              className="px-2.5 py-1 rounded-lg bg-green-500/15 border border-green-500/40 text-green-300 text-[10px] font-bold hover:bg-green-500/25"
                            >
                              💬 Live Chat
                            </Link>

                            {!t.payoutTransferred ? (
                              <>
                                <button
                                  disabled={isBusy}
                                  onClick={() => openWalletPayModal(t)}
                                  className="px-2.5 py-1 rounded-lg bg-amber-400 text-black font-black text-[10px] uppercase hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                                >
                                  💰 Pay to Wallet
                                </button>
                                <button
                                  disabled={isBusy}
                                  onClick={() => handlePayWinner(t, 'paystack')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-400 text-black font-black text-[10px] uppercase hover:bg-emerald-300 disabled:opacity-50 cursor-pointer"
                                >
                                  💸 Send MoMo
                                </button>
                                <button
                                  disabled={isBusy}
                                  onClick={() => handlePayWinner(t, 'manual')}
                                  className="px-2 py-1 rounded-lg bg-zinc-800 border border-emerald-500/40 text-emerald-300 font-bold text-[10px] hover:bg-zinc-700 disabled:opacity-50 cursor-pointer"
                                >
                                  ✓ Mark Paid
                                </button>
                              </>
                            ) : (
                              <span className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold">
                                Paid ({t.payoutReference || 'MoMo'})
                              </span>
                            )}
                          </div>
                        )}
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

      {markWinTicket && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm p-4">
          <div className="flex min-h-full items-center justify-center">
            <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-zinc-950 border border-emerald-400/50 p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-black uppercase tracking-widest mb-1">
                  🏆 Declare Winning Ticket
                </span>
                <h3 className="text-lg font-black text-white">
                  {markWinTicket.bookingCode} • {markWinTicket.drawName}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Player: {markWinTicket.customerPhone} • {markWinTicket.gameType} • Numbers:{' '}
                  {markWinTicket.numbers.map((n) => (n < 10 ? `0${n}` : n)).join(', ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMarkWinTicket(null)}
                className="text-zinc-400 hover:text-white text-lg font-bold px-2"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmMarkWinner} className="space-y-4">
              {markWinError && (
                <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-3.5 py-2.5 text-xs font-bold text-red-300">
                  ❌ {markWinError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                  Ticket Outcome
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMarkWinOutcome('WON')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black uppercase tracking-wider transition cursor-pointer ${
                      markWinOutcome === 'WON'
                        ? 'bg-emerald-400 text-black border-emerald-300'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    🏆 Person Won
                  </button>
                  <button
                    type="button"
                    onClick={() => setMarkWinOutcome('LOST')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black uppercase tracking-wider transition cursor-pointer ${
                      markWinOutcome === 'LOST'
                        ? 'bg-amber-400 text-black border-amber-300'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    😔 Person Lost
                  </button>
                </div>
              </div>

              {markWinOutcome === 'LOST' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-amber-300 mb-1.5">
                      Choose Encouragement Message
                    </label>
                    <div className="space-y-1.5">
                      {LOSS_ENCOURAGEMENT_MESSAGES.map((msg, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setMarkWinLossMessage(msg)}
                          className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition cursor-pointer ${
                            markWinLossMessage === msg
                              ? 'bg-amber-500/20 border-amber-400 text-amber-100 font-bold'
                              : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          {msg}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Message to Player (Editable)
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={markWinLossMessage}
                      onChange={(e) => setMarkWinLossMessage(e.target.value)}
                      className="w-full rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setMarkWinTicket(null)}
                      disabled={markWinSubmitting}
                      className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-bold hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={markWinSubmitting}
                      className="px-5 py-2.5 rounded-xl bg-amber-400 text-black text-xs font-black uppercase tracking-wider hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                    >
                      {markWinSubmitting ? 'Sending...' : '💬 Mark Lost & Send Message'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                  Win Payout Amount (GH₵)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={markWinAmount}
                  onChange={(e) => setMarkWinAmount(e.target.value)}
                  placeholder="e.g. 220.00"
                  className="w-full rounded-xl bg-zinc-900 border border-emerald-500/40 px-4 py-3 text-white font-black text-base focus:outline-none focus:border-emerald-400"
                />
                <p className="text-[11px] text-zinc-400 mt-1">
                  Ticket Min Win: GH₵ {markWinTicket.minWinGhs.toFixed(2)} (you can confirm or adjust)
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                  Payout Method
                </label>
                <div className="grid grid-cols-1 gap-2">
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer text-xs ${
                      markWinPayoutMode === 'paystack'
                        ? 'bg-emerald-950/40 border-emerald-400 text-emerald-100'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payoutMode"
                      checked={markWinPayoutMode === 'paystack'}
                      onChange={() => setMarkWinPayoutMode('paystack')}
                      className="mt-0.5 accent-emerald-400"
                    />
                    <span>
                      <strong className="text-emerald-300">💸 Send Real MoMo (Paystack Transfer)</strong>
                      <span className="block text-[11px] text-zinc-400">
                        Deducts from your Paystack balance and sends real GHS to the winner&apos;s MoMo number.
                      </span>
                    </span>
                  </label>
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer text-xs ${
                      markWinPayoutMode === 'wallet'
                        ? 'bg-amber-950/30 border-amber-400 text-amber-100'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payoutMode"
                      checked={markWinPayoutMode === 'wallet'}
                      onChange={() => setMarkWinPayoutMode('wallet')}
                      className="mt-0.5 accent-amber-400"
                    />
                    <span>
                      <strong className="text-amber-300">💰 Credit Winner&apos;s System Wallet</strong>
                      <span className="block text-[11px] text-zinc-400">
                        Credits the winner&apos;s in-app Wallet so they can withdraw to MoMo anytime.
                      </span>
                    </span>
                  </label>
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer text-xs ${
                      markWinPayoutMode === 'none'
                        ? 'bg-zinc-800/80 border-zinc-500 text-white'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payoutMode"
                      checked={markWinPayoutMode === 'none'}
                      onChange={() => setMarkWinPayoutMode('none')}
                      className="mt-0.5 accent-zinc-400"
                    />
                    <span>
                      <strong>🏆 Mark Winner Only (Pay Later)</strong>
                    </span>
                  </label>
                </div>
              </div>

              {markWinPayoutMode !== 'none' && (
                <div className="space-y-3 rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                      Send From (Your MoMo / Sender Number)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={markWinSenderPhone}
                        onChange={(e) => setMarkWinSenderPhone(e.target.value)}
                        placeholder="e.g. 0544893582"
                        className="flex-1 rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-white text-xs font-bold focus:outline-none focus:border-amber-400"
                      />
                      <select
                        value={markWinSenderProvider}
                        onChange={(e) => setMarkWinSenderProvider(e.target.value)}
                        className="rounded-xl bg-zinc-950 border border-zinc-700 px-2.5 py-2 text-white text-xs font-bold focus:outline-none"
                      >
                        <option value="MTN">MTN</option>
                        <option value="TELECEL">Telecel</option>
                        <option value="AT">AT</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-300 mb-1">
                      Send To (Winner&apos;s MoMo Number)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={markWinRecipientPhone}
                        onChange={(e) => setMarkWinRecipientPhone(e.target.value)}
                        placeholder="e.g. 0559108801"
                        className="flex-1 rounded-xl bg-zinc-950 border border-emerald-500/40 px-3 py-2 text-white text-xs font-bold focus:outline-none focus:border-emerald-400"
                      />
                      <select
                        value={markWinRecipientProvider}
                        onChange={(e) => setMarkWinRecipientProvider(e.target.value)}
                        className="rounded-xl bg-zinc-950 border border-emerald-500/40 px-2.5 py-2 text-white text-xs font-bold focus:outline-none"
                      >
                        <option value="MTN">MTN</option>
                        <option value="TELECEL">Telecel</option>
                        <option value="AT">AT</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMarkWinTicket(null)}
                  disabled={markWinSubmitting}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-bold hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={markWinSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-emerald-400 text-black text-xs font-black uppercase tracking-wider hover:bg-emerald-300 disabled:opacity-50 cursor-pointer"
                >
                  {markWinSubmitting
                    ? 'Sending Payout...'
                    : markWinPayoutMode === 'paystack'
                    ? '💸 Confirm Win & Send MoMo'
                    : markWinPayoutMode === 'wallet'
                    ? '💰 Confirm Win & Pay to Wallet'
                    : '🏆 Confirm Win Only'}
                </button>
              </div>
                </>
              )}
            </form>
            </div>
          </div>
        </div>
      )}

      {walletPayTicket && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm p-4">
          <div className="flex min-h-full items-center justify-center">
            <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-zinc-950 border border-amber-400/50 p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-black uppercase tracking-widest mb-1">
                    💰 Pay Winnings to Player Wallet
                  </span>
                  <h3 className="text-lg font-black text-white">
                    {walletPayTicket.bookingCode} • {walletPayTicket.drawName}
                  </h3>
                  <p className="text-xs text-zinc-300 mt-1">
                    Player Number:{' '}
                    <strong className="text-amber-300 font-mono">
                      {walletPayTicket.customerPhone}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWalletPayTicket(null)}
                  className="text-zinc-400 hover:text-white text-lg font-bold px-2"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleConfirmWalletPay} className="space-y-4">
                {walletPayError && (
                  <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-3.5 py-2.5 text-xs font-bold text-red-300">
                    ❌ {walletPayError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                    Amount to Pay to Wallet (GH₵)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={walletPayAmount}
                    onChange={(e) => setWalletPayAmount(e.target.value)}
                    placeholder="e.g. 1800.00"
                    className="w-full rounded-xl bg-zinc-900 border border-amber-400/50 px-4 py-3 text-white font-black text-base focus:outline-none focus:border-amber-400"
                  />
                  <p className="text-[11px] text-zinc-400 mt-1.5">
                    This credits real spendable GH₵ directly into{' '}
                    <strong className="text-white">{walletPayTicket.customerPhone}</strong>&apos;s
                    Wallet balance so they can stake another bet or withdraw to MoMo.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setWalletPayTicket(null)}
                    disabled={walletPaySubmitting}
                    className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-bold hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={walletPaySubmitting}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 text-black text-xs font-black uppercase tracking-wider hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                  >
                    {walletPaySubmitting
                      ? 'Crediting Wallet...'
                      : `💰 Pay GH₵ ${Number(walletPayAmount || 0).toFixed(2)} to Wallet`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
