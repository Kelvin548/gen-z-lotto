'use client';

import { useState, useEffect } from 'react';
import {
  DEFAULT_WEEKLY_DRAWS,
  ScheduledDrawItem,
  findNextActiveDraw,
  isDrawOpenToday,
  normalizeScheduledDraws,
  sortDrawsByUpcoming,
} from '@/lib/lottery/draw-schedule';

function calculateCombinations(n: number, r: number): number {
  if (n < r) return 0;
  let numerator = 1;
  let denominator = 1;
  for (let i = 0; i < r; i++) {
    numerator *= (n - i);
    denominator *= (i + 1);
  }
  return numerator / denominator;
}

export default function PlayArenaPage() {
  const [isMounted, setIsMounted] = useState(false);
  const [drawsList, setDrawsList] = useState<ScheduledDrawItem[]>(DEFAULT_WEEKLY_DRAWS);
  const [hasManualDrawSelection, setHasManualDrawSelection] = useState(false);

  const [selectedGameType, setSelectedGameType] = useState('Banker');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [bankerNumber, setBankerNumber] = useState<number | null>(null);

  const [stakePerLine, setStakePerLine] = useState<number>(0);
  const [customStakeInput, setCustomStakeInput] = useState<string>('');

  const [selectedDraw, setSelectedDraw] = useState('');
  const [closingTime, setClosingTime] = useState('');

  const [searchBookingCode, setSearchBookingCode] = useState('');
  const [searchedTicketResult, setSearchedTicketResult] = useState<any>(null);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);

  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [checkoutMethod, setCheckoutMethod] = useState<'wallet' | 'momo'>('wallet');
  const [walletBalanceMinor, setWalletBalanceMinor] = useState<number | null>(null);
  const [momoNumber, setMomoNumber] = useState('');
  const [momoProvider, setMomoProvider] = useState('MTN');
  const [isProcessing, setIsProcessing] = useState(false);
  const [momoStep, setMomoStep] = useState<'form' | 'otp' | 'awaiting_pin'>('form');
  const [momoReference, setMomoReference] = useState('');
  const [momoOtp, setMomoOtp] = useState('');
  const [momoPromptText, setMomoPromptText] = useState('');
  const [momoError, setMomoError] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);

  const loadWalletBalance = async () => {
    try {
      const res = await fetch('/api/wallet', { cache: 'no-store' });
      if (!res.ok) {
        setWalletBalanceMinor(null);
        return;
      }
      const data = await res.json();
      if (data?.success && typeof data.wallet?.availableBalanceMinor === 'number') {
        setWalletBalanceMinor(data.wallet.availableBalanceMinor);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    setIsMounted(true);
    const savedAdminDraws = localStorage.getItem('gen_z_lotto_active_draws');
    let rawDraws: any[] = DEFAULT_WEEKLY_DRAWS;

    if (savedAdminDraws) {
      try {
        const parsed = JSON.parse(savedAdminDraws);
        if (Array.isArray(parsed) && parsed.length > 0) {
          rawDraws = parsed;
        }
      } catch (e) {
        console.error(e);
      }
    }

    const now = new Date();
    const normalized = normalizeScheduledDraws(rawDraws, now);
    const sorted = sortDrawsByUpcoming(normalized, now);
    setDrawsList(sorted);

    // Automatically select the currently due/upcoming active draw as the default
    const nextDraw = findNextActiveDraw(sorted, now);
    if (nextDraw) {
      setSelectedDraw(nextDraw.name);
      setClosingTime(`${nextDraw.day}, ${nextDraw.closingTime}`);
    }

    loadWalletBalance();
  }, []);

  useEffect(() => {
    if (hasManualDrawSelection || drawsList.length === 0) return;

    const timer = setInterval(() => {
      const now = new Date();
      const sorted = sortDrawsByUpcoming(drawsList, now);
      const nextDraw = findNextActiveDraw(sorted, now);
      setDrawsList(sorted);
      if (nextDraw) {
        setSelectedDraw(nextDraw.name);
        setClosingTime(`${nextDraw.day}, ${nextDraw.closingTime}`);
      }
    }, 30000);

    return () => clearInterval(timer);
  }, [hasManualDrawSelection, drawsList]);

  const gameTypes = [
    'Direct 1', 'Direct 2', 'Direct 3', 'Direct 4',
    'Direct 5', 'Perm 2', 'Perm 3', 'Banker'
  ];

  const stakeOptions = [10, 20, 50, 89];

  const handleDrawChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const drawName = e.target.value;
    setHasManualDrawSelection(true);
    setSelectedDraw(drawName);
    const found = drawsList.find((d) => d.name === drawName);
    if (found) {
      setClosingTime(`${found.day}, ${found.closingTime}`);
    }
  };

  const getMaxNumbers = (type: string) => {
    switch (type) {
      case 'Direct 1': return 1;
      case 'Direct 2': return 2;
      case 'Direct 3': return 3;
      case 'Direct 4': return 4;
      case 'Direct 5': return 5;
      case 'Perm 2': return 25; 
      case 'Perm 3': return 10; 
      case 'Banker': return 1; 
      default: return 10;
    }
  };

  const getRequiredSelectionSize = (type: string) => {
    switch (type) {
      case 'Perm 2': return 2;
      case 'Perm 3': return 3;
      default: return 1;
    }
  };

  const calculateTotalLines = () => {
    if (selectedGameType === 'Banker') {
      return bankerNumber !== null ? 89 : 0;
    }
    if (selectedGameType.startsWith('Perm')) {
      const r = getRequiredSelectionSize(selectedGameType);
      return calculateCombinations(selectedNumbers.length, r);
    }
    const required = getMaxNumbers(selectedGameType);
    return selectedNumbers.length === required ? 1 : 0;
  };

  const totalLines = calculateTotalLines();
  const baseTotalStake = selectedGameType === 'Banker'
    ? (bankerNumber !== null ? totalLines * stakePerLine : 0)
    : (totalLines * stakePerLine);

  const discountAmount = baseTotalStake * 0.20;
  const finalPayable = baseTotalStake - discountAmount;

  const getPotentialWins = () => {
    if (selectedGameType === 'Banker') {
      if (bankerNumber === null) return { minWin: 0, maxWin: 0 };
      const winVal = stakePerLine * 880; 
      return { minWin: winVal, maxWin: winVal };
    }

    if (totalLines <= 0) return { minWin: 0, maxWin: 0 };

    let baseMultiplier = 220;
    if (selectedGameType === 'Direct 1') baseMultiplier = 44;
    if (selectedGameType === 'Direct 2') baseMultiplier = 220;
    if (selectedGameType === 'Direct 3') baseMultiplier = 1800;
    if (selectedGameType === 'Direct 4') baseMultiplier = 4500;
    if (selectedGameType === 'Direct 5') baseMultiplier = 38000;
    if (selectedGameType === 'Perm 2') baseMultiplier = 220;
    if (selectedGameType === 'Perm 3') baseMultiplier = 1800;

    const minWin = stakePerLine * baseMultiplier;
    const maxWin = selectedGameType.startsWith('Perm')
      ? calculateCombinations(
          Math.min(selectedNumbers.length, 5),
          getRequiredSelectionSize(selectedGameType)
        ) *
        stakePerLine *
        baseMultiplier
      : minWin;
    return { minWin, maxWin };
  };

  const { minWin, maxWin } = getPotentialWins();

  const handleGameTypeChange = (type: string) => {
    setSelectedGameType(type);
    setSelectedNumbers([]); 
    setBankerNumber(null);
  };

  const toggleNumber = (num: number) => {
    if (selectedGameType === 'Banker') {
      if (bankerNumber === num) {
        setBankerNumber(null);
      } else {
        setBankerNumber(num);
      }
      return;
    }

    const maxAllowed = getMaxNumbers(selectedGameType);
    if (selectedNumbers.includes(num)) {
      setSelectedNumbers(selectedNumbers.filter((n) => n !== num));
    } else {
      if (maxAllowed === 1) {
        setSelectedNumbers([num]);
      } else if (selectedNumbers.length < maxAllowed) {
        setSelectedNumbers([...selectedNumbers, num].sort((a, b) => a - b));
      } else {
        alert(`${selectedGameType} allows a maximum of ${maxAllowed} number(s).`);
      }
    }
  };

  const clearSelectedNumbers = () => {
    if (selectedGameType === 'Banker') {
      setBankerNumber(null);
    } else {
      setSelectedNumbers([]);
    }
  };

  const handlePresetSelect = (amount: number) => {
    setStakePerLine(amount);
    setCustomStakeInput(amount.toString());
  };

  const handleCustomStakeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setCustomStakeInput(val);
    const parsed = parseFloat(val);
    if (!isNaN(parsed) && parsed > 0) {
      setStakePerLine(parsed);
    } else {
      setStakePerLine(0);
    }
  };

  const handleSearchBookingCode = () => {
    if (!searchBookingCode.trim()) {
      alert('Please enter a booking code to search.');
      return;
    }
    const allTickets = JSON.parse(localStorage.getItem('admin_all_tickets') || '[]');
    const found = allTickets.find((t: any) => t.bookingCode === searchBookingCode.trim() || t.id === searchBookingCode.trim());
    if (found) {
      setSearchedTicketResult(found);
      setIsSearchModalOpen(true);
    } else {
      alert('Booking code not found in active records.');
    }
  };

  const handleOpenPaymentModal = () => {
    if (selectedGameType === 'Banker') {
      if (bankerNumber === null) {
        alert('Banker requires exactly 1 number selection.');
        return;
      }
    } else if (selectedGameType.startsWith('Direct')) {
      const requiredCount = getMaxNumbers(selectedGameType);
      if (selectedNumbers.length !== requiredCount) {
        alert(`${selectedGameType} requires exactly ${requiredCount} number(s). You have selected ${selectedNumbers.length}.`);
        return;
      }
    } else if (selectedGameType === 'Perm 2' && selectedNumbers.length < 2) {
      alert('Perm 2 requires at least 2 numbers selected.');
      return;
    } else if (selectedGameType === 'Perm 3' && (selectedNumbers.length < 3 || selectedNumbers.length > 10)) {
      alert('Perm 3 requires between 3 and 10 numbers selected.');
      return;
    }

    if (totalLines <= 0) {
      alert('Invalid selection for this game type.');
      return;
    }
    if (finalPayable <= 0) {
      alert('Please enter a valid stake amount.');
      return;
    }
    setMomoStep('form');
    setMomoReference('');
    setMomoOtp('');
    setMomoPromptText('');
    setMomoError('');
    setNeedsAuth(false);
    const payableMinor = Math.round(finalPayable * 100);
    setCheckoutMethod(
      walletBalanceMinor !== null && walletBalanceMinor >= payableMinor
        ? 'wallet'
        : 'momo'
    );
    loadWalletBalance();
    setIsPaymentModalOpen(true);
  };

  const finalizeTicketAfterPayment = (
    paymentRef: string,
    dbBookingCode?: string | null,
    methodLabel?: string
  ) => {
    const bookingCode = dbBookingCode || `BK-${Math.floor(100000 + Math.random() * 900000)}`;
    const currentUser = momoNumber ? `${momoProvider} (${momoNumber})` : 'Customer';

    const ticketNumbers = selectedGameType === 'Banker'
      ? [bankerNumber]
      : selectedNumbers;

    const now = new Date();
    const timestampString = now.toLocaleString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });

    const newTicket = {
      id: `#TKT-${Math.floor(1000 + Math.random() * 9000)}`,
      bookingCode: bookingCode,
      paymentReference: paymentRef,
      username: currentUser,
      customerPhone: momoNumber,
      gameType: selectedGameType,
      gameName: selectedDraw,
      numbers: ticketNumbers,
      bankerNumber: selectedGameType === 'Banker' ? bankerNumber : null,
      secondaryNumbers: [],
      stakePerLine: stakePerLine,
      lines: totalLines,
      total: finalPayable,
      originalTotal: baseTotalStake,
      discount: discountAmount,
      minWin: minWin,
      maxWin: maxWin,
      date: new Date().toLocaleDateString(),
      createdAt: timestampString,
      closingTime: closingTime,
      status: 'Active',
      paymentMethod: methodLabel || `${momoProvider} MoMo (${momoNumber}) via Paystack`
    };

    const currentUserKey = localStorage.getItem('active_username') || 'customer_user';
    const storageKey = `user_tickets_${currentUserKey}`;
    const existingUserTickets = JSON.parse(localStorage.getItem(storageKey) || '[]');
    localStorage.setItem(storageKey, JSON.stringify([newTicket, ...existingUserTickets]));

    const generalTickets = JSON.parse(localStorage.getItem('gen z lotto tickets') || '[]');
    localStorage.setItem('gen z lotto tickets', JSON.stringify([newTicket, ...generalTickets]));

    const masterLedger = JSON.parse(localStorage.getItem('admin_all_tickets') || '[]');
    localStorage.setItem('admin_all_tickets', JSON.stringify([newTicket, ...masterLedger]));

    setIsProcessing(false);
    setIsPaymentModalOpen(false);
    setMomoStep('form');
    setSelectedNumbers([]);
    setBankerNumber(null);

    alert(
      methodLabel
        ? `${methodLabel} stake confirmed! Booking Code: ${bookingCode}`
        : `Paystack MoMo payment confirmed! Booking Code: ${bookingCode}`
    );
    window.location.href = '/customer/tickets';
  };

  const handleWalletStakePayment = async () => {
    setMomoError('');
    setNeedsAuth(false);

    if (finalPayable < 0.5) {
      setMomoError('Minimum wallet stake is GH₵ 0.50.');
      return;
    }

    setIsProcessing(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `WS-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const ticketNumbers =
        selectedGameType === 'Banker' ? [bankerNumber] : selectedNumbers;

      const res = await fetch('/api/tickets/wallet-stake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drawName: selectedDraw,
          gameType: selectedGameType,
          numbers: ticketNumbers,
          bankerNumber: selectedGameType === 'Banker' ? bankerNumber : null,
          lines: totalLines,
          stakePerLine,
          finalPayableGhs: finalPayable,
          minWin,
          maxWin,
          closingTime,
          idempotencyKey,
        }),
      });

      if (res.status === 401) {
        setNeedsAuth(true);
        setMomoError('Please sign in first to stake using your wallet.');
        return;
      }

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMomoError(data?.errors?.[0] || 'Unable to place bet from wallet.');
        return;
      }

      if (typeof data.availableBalanceMinor === 'number') {
        setWalletBalanceMinor(data.availableBalanceMinor);
      }

      finalizeTicketAfterPayment(data.reference, data.bookingCode, 'Wallet');
    } catch {
      setMomoError('Network error while staking from wallet.');
    } finally {
      setIsProcessing(false);
    }
  };

  const checkMomoPaymentStatus = async (refToCheck: string) => {
    if (!refToCheck) return false;
    try {
      const res = await fetch('/api/wallet/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: refToCheck }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        finalizeTicketAfterPayment(refToCheck, data.ticket?.bookingCode);
        return true;
      }

      if (data.status === 'failed') {
        setMomoError(data?.errors?.[0] || 'Mobile Money payment failed or was declined.');
        setMomoStep('form');
        return true;
      }
    } catch {
      // Keep waiting during transient network errors
    }
    return false;
  };

  useEffect(() => {
    if (!isPaymentModalOpen || momoStep !== 'awaiting_pin' || !momoReference) {
      return;
    }

    let stopped = false;
    let attempts = 0;

    const interval = setInterval(async () => {
      if (stopped) return;
      attempts += 1;
      const done = await checkMomoPaymentStatus(momoReference);
      if (done || attempts >= 45) {
        stopped = true;
        clearInterval(interval);
        if (!done && attempts >= 45) {
          setMomoError('Approval timed out after 3 minutes. If you already approved on your phone, click "Check Status".');
        }
      }
    }, 4000);

    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [isPaymentModalOpen, momoStep, momoReference]);

  const handlePaystackMomoNextStep = (data: any) => {
    setMomoReference(data.reference);
    if (data.status === 'success') {
      finalizeTicketAfterPayment(data.reference, data.ticket?.bookingCode);
      return;
    }
    if (data.status === 'send_otp') {
      setMomoPromptText(data.displayText || 'Enter the OTP code sent to your phone.');
      setMomoStep('otp');
      return;
    }
    setMomoPromptText(
      data.displayText ||
        'Approve the Mobile Money prompt on your phone by entering your MoMo PIN.'
    );
    setMomoStep('awaiting_pin');
  };

  const handleProcessMomoPayment = async () => {
    setMomoError('');
    setNeedsAuth(false);

    if (!momoNumber || momoNumber.replace(/\D/g, '').length < 10) {
      setMomoError('Please enter a valid 10-digit Ghana Mobile Money number (e.g. 0544893582).');
      return;
    }

    const amountMinor = Math.round(finalPayable * 100);
    if (amountMinor < 100) {
      setMomoError('Minimum Paystack Mobile Money payment is GH₵ 1.00.');
      return;
    }

    setIsProcessing(true);

    try {
      const ticketNumbers = selectedGameType === 'Banker' ? [bankerNumber] : selectedNumbers;
      const res = await fetch('/api/payments/momo/charge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: momoNumber,
          provider: momoProvider,
          amountMinor,
          betDetails: {
            drawName: selectedDraw,
            gameType: selectedGameType,
            numbers: ticketNumbers,
            bankerNumber: selectedGameType === 'Banker' ? bankerNumber : null,
            lines: totalLines,
            stakePerLine,
            minWin,
            maxWin,
            closingTime,
            momoPhone: momoNumber,
            momoProvider,
          },
        }),
      });

      if (res.status === 401) {
        setNeedsAuth(true);
        setMomoError('Please sign in first to authorize Mobile Money payments.');
        return;
      }

      const data = await res.json();

      if (!res.ok || !data.success) {
        setMomoError(data?.errors?.[0] || 'Paystack could not trigger Mobile Money prompt.');
        return;
      }

      handlePaystackMomoNextStep(data);
    } catch (error: any) {
      setMomoError(error?.message || 'Network error while contacting Paystack.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSubmitMomoOtp = async () => {
    setMomoError('');
    if (!momoOtp.trim() || momoOtp.trim().length < 4) {
      setMomoError('Please enter the OTP code sent to your phone.');
      return;
    }

    setIsProcessing(true);
    try {
      const res = await fetch('/api/payments/momo/submit-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: momoReference,
          otp: momoOtp.trim(),
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setMomoError(data?.errors?.[0] || 'Invalid OTP code. Please try again.');
        return;
      }

      handlePaystackMomoNextStep(data);
    } catch (error: any) {
      setMomoError(error?.message || 'Network error while verifying OTP.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isMounted) {
    return null;
  }

  return (
    <div className="space-y-6 relative z-10">
      <div>
        <h2 className="text-3xl font-black tracking-tight text-white mb-1">5/90 Play Arena</h2>
        <p className="text-xs text-zinc-400">Select your draw, game type, and numbers to lock in your stake.</p>
      </div>

      <div className="bg-zinc-950/85 backdrop-blur-xl border border-amber-500/35 rounded-3xl p-4 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 font-black">🔑</span>
          <div>
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">Have a Booking Code?</h4>
            <p className="text-[11px] text-zinc-400">Paste your code below to instantly load and review a stake.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input
            type="text"
            placeholder="e.g. BK-482910"
            value={searchBookingCode}
            onChange={(e) => setSearchBookingCode(e.target.value)}
            className="rounded-xl bg-zinc-900 border border-zinc-800 px-4 py-2.5 text-xs text-white font-semibold focus:outline-none focus:border-amber-400 w-full sm:w-48"
          />
          <button
            onClick={handleSearchBookingCode}
            className="rounded-xl bg-amber-400 px-5 py-2.5 text-black text-xs font-black uppercase tracking-wider hover:bg-amber-300 transition shrink-0 cursor-pointer"
          >
            Search
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-zinc-950/60 backdrop-blur-xl border border-zinc-800/80 rounded-3xl p-6 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                1. Select Active Draw
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                Auto-selected for due schedule
              </span>
            </div>
            <select 
              value={selectedDraw} 
              onChange={handleDrawChange}
              className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 p-4 text-white text-sm font-semibold focus:outline-none focus:border-amber-400 transition-all cursor-pointer"
            >
              {drawsList.map((draw, index) => {
                const openToday = isDrawOpenToday(draw);
                const label =
                  index === 0
                    ? `★ ${draw.name} — Active Now (Closes ${draw.closingTime}, ${draw.day})`
                    : openToday
                    ? `${draw.name} — Open Today (Closes ${draw.closingTime})`
                    : `${draw.name} — Closes at ${draw.closingTime} (${draw.day})`;
                return (
                  <option key={draw.name} value={draw.name}>
                    {label}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="bg-zinc-950/60 backdrop-blur-xl border border-zinc-800/80 rounded-3xl p-6 shadow-xl space-y-4">
            <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest">
              2. Select Game Type
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {gameTypes.map((type) => {
                const isSelected = selectedGameType === type;
                return (
                  <button
                    key={type}
                    onClick={() => handleGameTypeChange(type)}
                    className={`py-3.5 px-4 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                      isSelected
                        ? 'bg-amber-400 border-amber-400 text-black shadow-lg shadow-amber-400/20 scale-[1.02]'
                        : 'bg-zinc-900/80 border-zinc-800 text-zinc-300 hover:border-amber-500/40 hover:text-white'
                    }`}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-zinc-950/60 backdrop-blur-xl border border-zinc-800/80 rounded-3xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest">
                  {selectedGameType === 'Banker'
                    ? 'Pick Numbers (1 more)'
                    : `3. Select Numbers (1 to 90) — Max: ${getMaxNumbers(selectedGameType)}`}
                </h3>
              </div>
              <div className="flex items-center gap-3">
                {((selectedGameType === 'Banker' && bankerNumber !== null) || (selectedGameType !== 'Banker' && selectedNumbers.length > 0)) && (
                  <button
                    onClick={clearSelectedNumbers}
                    className="text-[11px] text-red-400 hover:text-red-300 font-bold uppercase transition cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                {selectedGameType === 'Banker' ? (
                  <div className="text-xs text-zinc-400 font-semibold">
                    Selected Number: <strong className="text-amber-400">{bankerNumber !== null ? (bankerNumber < 10 ? `0${bankerNumber}` : bankerNumber) : 'None'}</strong>
                  </div>
                ) : (
                  <span className="text-xs text-zinc-400 font-semibold">
                    Selected: <strong className="text-amber-400">{selectedNumbers.length}</strong> / {getMaxNumbers(selectedGameType)}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 max-h-[340px] overflow-y-auto pr-2 custom-scrollbar">
              {Array.from({ length: 90 }, (_, i) => i + 1).map((num) => {
                const isBanker = selectedGameType === 'Banker' && bankerNumber === num;
                const isSelectedStandard = selectedGameType !== 'Banker' && selectedNumbers.includes(num);

                let btnStyle = 'bg-zinc-900/90 border border-zinc-800 text-zinc-300 hover:border-amber-500/50 hover:text-white';
                if (isBanker || isSelectedStandard) {
                  btnStyle = 'bg-amber-400 text-black shadow-lg shadow-amber-400/30 scale-105 border-amber-300 ring-2 ring-amber-400';
                }

                return (
                  <button
                    key={num}
                    onClick={() => toggleNumber(num)}
                    className={`h-11 rounded-xl font-black text-xs transition-all flex items-center justify-center cursor-pointer ${btnStyle}`}
                  >
                    {num < 10 ? `0${num}` : num}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-zinc-950/90 backdrop-blur-2xl border border-amber-500/40 rounded-3xl p-6 shadow-2xl relative sticky top-6 space-y-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-black uppercase tracking-wider text-white">Bet Slip</h3>
              <span className="px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10px] font-black uppercase tracking-widest">
                {selectedGameType}
              </span>
            </div>
            <p className="text-xs text-zinc-400">Review your selections before placement.</p>

            <div className="space-y-2.5 pt-2 border-t border-zinc-900 text-xs">
              <div className="flex justify-between text-zinc-300">
                <span>Price:</span>
                <span className="font-bold text-amber-400">GH¢ {baseTotalStake.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Minimum Win:</span>
                <span className="font-black text-emerald-400">GH¢ {minWin.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>LINES:</span>
                <span className="font-black text-white">{totalLines}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Game Type:</span>
                <span className="font-black text-amber-400 uppercase">{selectedGameType}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Game:</span>
                <span className="font-black text-white">{selectedDraw}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Closing Time:</span>
                <span className="font-black text-white">{closingTime}</span>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Draw Date:</span>
                <span className="font-black text-white">{new Date().toLocaleDateString()}</span>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-zinc-900">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Amount (GH¢):</span>
              
              <div className="grid grid-cols-4 gap-2">
                {stakeOptions.map((amount) => {
                  const isSelected = stakePerLine === amount;
                  return (
                    <button
                      key={amount}
                      onClick={() => handlePresetSelect(amount)}
                      className={`py-2 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                        isSelected
                          ? 'bg-amber-400 border-amber-400 text-black shadow-md shadow-amber-400/20'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-amber-500/40'
                      }`}
                    >
                      {amount}
                    </button>
                  );
                })}
              </div>

              <div className="pt-2">
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-400">GH¢</span>
                  <input
                    type="number"
                    min="1"
                    placeholder="Enter amount..."
                    value={customStakeInput}
                    onChange={handleCustomStakeChange}
                    className="w-full rounded-2xl bg-zinc-900 border border-zinc-800 py-3 pl-14 pr-4 text-white text-xs font-bold focus:outline-none focus:border-amber-400 transition-all"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-900 space-y-2">
              {walletBalanceMinor !== null && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-semibold">Wallet Balance:</span>
                  <span className="font-black text-emerald-400">
                    GH¢ {(walletBalanceMinor / 100).toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase font-bold text-zinc-400">Final Payable:</span>
                <span className="text-xl font-black text-amber-400">
                  GH¢ {finalPayable.toFixed(2)}
                </span>
              </div>
            </div>

            <button
              onClick={handleOpenPaymentModal}
              disabled={
                selectedGameType === 'Banker'
                  ? (bankerNumber === null || finalPayable <= 0)
                  : (selectedNumbers.length === 0 || totalLines <= 0 || finalPayable <= 0)
              }
              className="w-full rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 py-4 font-black text-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 hover:opacity-95 disabled:opacity-50 transition-all active:scale-[0.98] cursor-pointer"
            >
              Play Game
            </button>
          </div>
        </div>
      </div>

      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-amber-500/30 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-white uppercase tracking-wider">
                {checkoutMethod === 'wallet' ? 'Wallet Stake Checkout' : 'Mobile Money Checkout'}
              </h3>
              <button
                onClick={() => {
                  setIsPaymentModalOpen(false);
                  setMomoStep('form');
                  setMomoError('');
                }}
                className="text-zinc-400 hover:text-white font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setCheckoutMethod('wallet');
                  setMomoError('');
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-black border transition cursor-pointer ${
                  checkoutMethod === 'wallet'
                    ? 'bg-emerald-400 text-black border-emerald-400'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-emerald-500/40'
                }`}
              >
                💰 Wallet Balance
              </button>
              <button
                type="button"
                onClick={() => {
                  setCheckoutMethod('momo');
                  setMomoError('');
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-black border transition cursor-pointer ${
                  checkoutMethod === 'momo'
                    ? 'bg-amber-400 text-black border-amber-400'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-amber-500/40'
                }`}
              >
                📱 Mobile Money
              </button>
            </div>

            <div className="bg-zinc-900/80 p-4 rounded-2xl border border-zinc-800 space-y-2 text-xs">
              <div className="flex justify-between text-zinc-400"><span>Game Type:</span> <span className="text-white font-bold">{selectedGameType}</span></div>
              {selectedGameType === 'Banker' && (
                <div className="flex justify-between text-zinc-400"><span>Banker Number:</span> <span className="text-amber-400 font-bold">{bankerNumber}</span></div>
              )}
              <div className="flex justify-between text-zinc-400"><span>Final Payable:</span> <span className="text-amber-400 font-black text-sm">GH¢ {finalPayable.toFixed(2)}</span></div>
              {checkoutMethod === 'wallet' && walletBalanceMinor !== null && (
                <div className="flex justify-between text-zinc-400 pt-1 border-t border-zinc-800">
                  <span>Wallet Balance:</span>
                  <span
                    className={`font-black ${
                      walletBalanceMinor / 100 >= finalPayable ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    GH¢ {(walletBalanceMinor / 100).toFixed(2)}
                  </span>
                </div>
              )}
            </div>

            {momoError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold space-y-2">
                <p>{momoError}</p>
                {needsAuth && (
                  <a
                    href="/auth/login?from=/customer/play"
                    className="inline-block px-4 py-2 rounded-lg bg-amber-400 text-black font-black uppercase text-[11px]"
                  >
                    Sign In to Continue
                  </a>
                )}
              </div>
            )}

            {checkoutMethod === 'wallet' && (
              <div className="space-y-3">
                {walletBalanceMinor === null ? (
                  <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 text-center space-y-3">
                    <p className="text-xs text-zinc-300">
                      Sign in to stake directly using your Gen Z Lotto wallet balance.
                    </p>
                    <a
                      href="/auth/login?from=/customer/play"
                      className="inline-block px-5 py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase"
                    >
                      Sign In →
                    </a>
                  </div>
                ) : walletBalanceMinor / 100 < finalPayable ? (
                  <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-center space-y-3">
                    <p className="text-xs text-red-200 font-semibold">
                      Your wallet balance (GH₵ {(walletBalanceMinor / 100).toFixed(2)}) is lower than GH₵ {finalPayable.toFixed(2)}.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2 justify-center">
                      <a
                        href="/customer/wallet"
                        className="px-4 py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase"
                      >
                        Upload / Top Up Wallet →
                      </a>
                      <button
                        type="button"
                        onClick={() => setCheckoutMethod('momo')}
                        className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold text-xs cursor-pointer"
                      >
                        Pay via MoMo Instead
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex justify-between">
                      <span>Remaining After Stake:</span>
                      <strong className="text-emerald-300">
                        GH₵ {(walletBalanceMinor / 100 - finalPayable).toFixed(2)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={handleWalletStakePayment}
                      disabled={isProcessing}
                      className="w-full py-4 bg-emerald-400 hover:bg-emerald-300 text-black font-black text-xs uppercase tracking-wider rounded-2xl transition disabled:opacity-50 cursor-pointer"
                    >
                      {isProcessing
                        ? 'Placing Bet from Wallet...'
                        : `Stake GH¢ ${finalPayable.toFixed(2)} from Wallet`}
                    </button>
                  </>
                )}
              </div>
            )}

            {checkoutMethod === 'momo' && momoStep === 'form' && (
              <>
                <div className="space-y-3">
                  <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Select Mobile Network</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'MTN', label: 'MTN MoMo' },
                      { id: 'Telecel', label: 'Telecel' },
                      { id: 'AT', label: 'AT Money' },
                    ].map((prov) => (
                      <button
                        key={prov.id}
                        type="button"
                        onClick={() => setMomoProvider(prov.id)}
                        className={`py-2.5 rounded-xl text-xs font-black border transition cursor-pointer ${
                          momoProvider === prov.id
                            ? 'bg-amber-400 border-amber-400 text-black'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                        }`}
                      >
                        {prov.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Mobile Number</label>
                  <input
                    type="tel"
                    placeholder="054XXXXXXX"
                    value={momoNumber}
                    onChange={(e) => setMomoNumber(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-xs text-white font-bold focus:outline-none focus:border-amber-400"
                  />
                </div>

                <button
                  onClick={handleProcessMomoPayment}
                  disabled={isProcessing}
                  className="w-full py-4 bg-amber-400 hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider rounded-2xl transition disabled:opacity-50 cursor-pointer"
                >
                  {isProcessing ? 'Triggering Paystack MoMo...' : `Authorize GH¢ ${finalPayable.toFixed(2)}`}
                </button>
              </>
            )}

            {checkoutMethod === 'momo' && momoStep === 'otp' && (
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
                  {momoPromptText}
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Enter SMS OTP Code</label>
                  <input
                    type="text"
                    placeholder="Enter OTP code..."
                    value={momoOtp}
                    onChange={(e) => setMomoOtp(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-white font-bold tracking-widest focus:outline-none focus:border-amber-400"
                  />
                </div>
                <button
                  onClick={handleSubmitMomoOtp}
                  disabled={isProcessing}
                  className="w-full py-4 bg-amber-400 hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider rounded-2xl transition disabled:opacity-50 cursor-pointer"
                >
                  {isProcessing ? 'Verifying OTP...' : 'Submit OTP & Trigger MoMo Prompt'}
                </button>
              </div>
            )}

            {checkoutMethod === 'momo' && momoStep === 'awaiting_pin' && (
              <div className="space-y-4 text-center">
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <div className="text-sm font-black text-amber-400 uppercase">Check Your Phone</div>
                  <p className="text-xs text-zinc-200">{momoPromptText}</p>
                  <p className="text-[11px] font-mono text-zinc-400">Ref: {momoReference}</p>
                </div>
                <button
                  onClick={() => checkMomoPaymentStatus(momoReference)}
                  className="w-full py-3.5 bg-amber-400 hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider rounded-2xl transition cursor-pointer"
                >
                  I&apos;ve Approved — Check Status
                </button>
                <button
                  onClick={() => {
                    setMomoStep('form');
                    setMomoError('');
                  }}
                  className="w-full py-2.5 bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Use Another Number
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}