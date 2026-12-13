'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import FloatingBubbles from '@/components/FloatingBubbles';
import CustomerLiveChat from '@/components/CustomerLiveChat';
import {
  ChristmasEffects,
  ChristmasGreetingBanner,
} from '@/components/ChristmasTheme';
import { isChristmasSeason } from '@/lib/seasonal';

export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [balanceGhs, setBalanceGhs] = useState<string>('0.00');
  const [christmas, setChristmas] = useState<boolean>(false);
  const [loggingOut, setLoggingOut] = useState<boolean>(false);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      router.push('/auth/login');
      router.refresh();
    }
  };

  useEffect(() => {
    setChristmas(isChristmasSeason());
  }, []);

  useEffect(() => {
    fetch('/api/wallet', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data.wallet) {
          setBalanceGhs((Number(data.wallet.availableBalanceMinor || 0) / 100).toFixed(2));
        }
      })
      .catch(() => {});
  }, [pathname]);

  const navLinks = [
    { name: 'Home', href: '/customer/dashboard' },
    { name: 'Play', href: '/customer/play' },
    { name: 'Results', href: '/results' },
    { name: 'My Tickets', href: '/customer/tickets' },
    { name: 'Wallet', href: '/customer/wallet' },
    { name: 'Account', href: '/customer/account' },
  ];

  return (
    <div className="min-h-screen bg-[#0b0b0c] text-zinc-100 flex flex-col relative overflow-x-clip pb-20 md:pb-0 selection:bg-yellow-500 selection:text-black">
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <FloatingBubbles />
      </div>
      <ChristmasEffects />

      <header className="sticky top-0 z-50 hidden md:block border-b border-yellow-500/15 bg-[#0b0b0c]/95 backdrop-blur-md w-full">
        <div className="max-w-7xl mx-auto w-full px-8 py-4 flex items-center justify-between">
        <Link href="/customer/dashboard" className="flex items-center gap-3 group">
          <div className="relative">
            <Image
              src="/logo.png"
              alt="Gen Z Lotto Logo"
              width={40}
              height={40}
              className={`w-10 h-10 object-contain rounded-full border ${
                christmas
                  ? 'border-red-400/70 xmas-logo-glow'
                  : 'border-yellow-500/30 shadow-[0_0_15px_rgba(255,215,0,0.3)]'
              }`}
            />
            {christmas && (
              <span
                aria-hidden="true"
                className="absolute -top-2.5 -right-2 text-base leading-none animate-bounce drop-shadow"
              >
                🎅
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base font-black tracking-wider text-white">GEN Z LOTTO</span>
            {christmas && (
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-red-600/80 to-emerald-600/80 border border-amber-300/40 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-200 animate-pulse">
                🎄 Merry Xmas
              </span>
            )}
          </div>
        </Link>

        <nav className="flex items-center gap-6 text-sm font-semibold">
          {navLinks.map(link => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.name}
                href={link.href}
                className={`transition px-3 py-1.5 rounded-lg ${
                  isActive
                    ? 'bg-yellow-500/15 text-yellow-400 border border-yellow-500/30 shadow-sm'
                    : 'text-zinc-300 hover:text-yellow-400 hover:bg-zinc-900'
                }`}
              >
                {link.name}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-4">
          <Link href="/customer/wallet" className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-950/80 border border-yellow-500/20 hover:border-yellow-500/50 transition shadow-lg">
            <span className="text-xs text-zinc-400">Wallet:</span>
            <span className="text-sm font-bold text-yellow-400">GH¢ {balanceGhs}</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black text-xs uppercase tracking-wider shadow-md hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
          >
            {loggingOut ? 'Logging out...' : 'Logout'}
          </button>
        </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-7xl mx-auto w-full p-4 md:p-6">
        <ChristmasGreetingBanner />
        {children}
      </main>

      <nav aria-label="Mobile Navigation" className="md:hidden fixed bottom-0 left-0 right-0 bg-zinc-950/95 border-t border-yellow-500/20 z-50 px-4 py-2 flex items-center justify-around shadow-2xl backdrop-blur-lg">
        {[
          { name: 'Home', href: '/customer/dashboard', icon: '🏠' },
          { name: 'Play', href: '/customer/play', icon: '⚡' },
          { name: 'Tickets', href: '/customer/tickets', icon: '🎟️' },
          { name: 'Wallet', href: '/customer/wallet', icon: '💳' },
          { name: 'Account', href: '/customer/account', icon: '👤' },
        ].map(item => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.name}
              href={item.href}
              className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition ${
                isActive ? 'text-yellow-400 font-bold bg-yellow-500/10' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span className="text-lg">{item.icon}</span>
              <span className="text-[10px] mt-0.5">{item.name}</span>
            </Link>
          );
        })}
      </nav>

      <CustomerLiveChat />
    </div>
  );
}
