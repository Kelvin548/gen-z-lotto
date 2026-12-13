'use client';

// src/components/BrandLogo.tsx
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { isChristmasSeason } from '@/lib/seasonal';

export default function BrandLogo() {
  const [christmas, setChristmas] = useState(false);

  useEffect(() => {
    setChristmas(isChristmasSeason());
  }, []);

  return (
    <Link href="/" className="flex items-center gap-3 group">
      <div className="relative">
        <div
          className={`w-10 h-10 rounded-xl overflow-hidden bg-surface-card border flex items-center justify-center shadow-lg transition ${
            christmas
              ? 'border-red-400/70 xmas-logo-glow'
              : 'border-yellow-500/30 shadow-yellow-500/20 group-hover:border-yellow-500'
          }`}
        >
          {/* Using a standard img tag to ensure 100% reliable local asset loading */}
          <img
            src="/logo.png"
            alt="Gen Z Lotto Logo"
            className="w-full h-full object-cover"
          />
        </div>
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
        <span className="font-black tracking-wider text-xl gold-gradient-text">
          GEN Z LOTTO
        </span>
        {christmas && (
          <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-red-600/80 to-emerald-600/80 border border-amber-300/40 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-200 animate-pulse">
            🎄 Xmas
          </span>
        )}
      </div>
    </Link>
  );
}