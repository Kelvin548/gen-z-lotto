'use client';

import React, { useEffect, useState } from 'react';
import { isChristmasSeason } from '@/lib/seasonal';

const SNOWFLAKES = [
  { left: '4%', size: '12px', duration: '11s', delay: '0s', char: '❄' },
  { left: '10%', size: '16px', duration: '14s', delay: '2s', char: '✦' },
  { left: '16%', size: '10px', duration: '9s', delay: '4s', char: '❅' },
  { left: '23%', size: '14px', duration: '13s', delay: '1s', char: '❄' },
  { left: '30%', size: '11px', duration: '10s', delay: '5s', char: '❆' },
  { left: '37%', size: '15px', duration: '15s', delay: '0.5s', char: '❄' },
  { left: '44%', size: '10px', duration: '12s', delay: '3s', char: '✦' },
  { left: '52%', size: '14px', duration: '10.5s', delay: '1.5s', char: '❅' },
  { left: '59%', size: '12px', duration: '13.5s', delay: '4.5s', char: '❄' },
  { left: '66%', size: '16px', duration: '11.5s', delay: '2.5s', char: '❆' },
  { left: '73%', size: '11px', duration: '14.5s', delay: '0.8s', char: '❄' },
  { left: '80%', size: '15px', duration: '12.5s', delay: '3.5s', char: '✦' },
  { left: '87%', size: '12px', duration: '9.5s', delay: '1.2s', char: '❅' },
  { left: '94%', size: '14px', duration: '13s', delay: '2.8s', char: '❄' },
];

const LIGHT_COLORS = [
  'bg-red-500 shadow-red-500/80',
  'bg-emerald-400 shadow-emerald-400/80',
  'bg-amber-400 shadow-amber-400/80',
  'bg-sky-300 shadow-sky-300/80',
];

export function ChristmasEffects() {
  const [active, setActive] = useState(false);

  useEffect(() => {
    setActive(isChristmasSeason());
  }, []);

  if (!active) return null;

  return (
    <>
      {/* Twinkling Christmas String Lights at the very top */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 right-0 z-[60] flex justify-around px-2 py-0.5 overflow-hidden"
      >
        {Array.from({ length: 24 }).map((_, idx) => (
          <span
            key={idx}
            style={{ animationDelay: `${(idx % 4) * 0.35}s` }}
            className={`h-2 w-2 rounded-full shadow-[0_0_8px_2px] animate-pulse ${
              LIGHT_COLORS[idx % LIGHT_COLORS.length]
            }`}
          />
        ))}
      </div>

      {/* Gentle Falling Snowflakes Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
      >
        {SNOWFLAKES.map((flake, idx) => (
          <span
            key={idx}
            style={{
              left: flake.left,
              fontSize: flake.size,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
            }}
            className="xmas-snowflake absolute -top-6 text-white/60 select-none drop-shadow-[0_0_6px_rgba(255,255,255,0.6)]"
          >
            {flake.char}
          </span>
        ))}
      </div>
    </>
  );
}

export function ChristmasGreetingBanner() {
  const [active, setActive] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setActive(isChristmasSeason());
  }, []);

  if (!active || dismissed) return null;

  return (
    <div className="relative z-20 mb-4 rounded-2xl border border-emerald-400/40 bg-gradient-to-r from-red-950/80 via-emerald-950/80 to-amber-950/70 px-4 py-3 shadow-lg shadow-emerald-950/40 backdrop-blur-md">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-2xl animate-bounce">🎄</span>
          <div>
            <p className="text-xs sm:text-sm font-black tracking-wide text-amber-300">
              Merry Christmas &amp; Happy Holidays from Gen Z Lotto! 🎅✨
            </p>
            <p className="text-[11px] text-emerald-100/90">
              Wishing you joy, celebration, and lucky winning numbers this festive season! 🎁
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss Christmas greeting"
          className="rounded-lg px-2 py-1 text-xs font-bold text-zinc-300 hover:bg-white/10 hover:text-white transition"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
