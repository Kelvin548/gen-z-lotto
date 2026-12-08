'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

export interface PublishedResultItem {
  id: string;
  drawName: string;
  date: string;
  winningNumbers: string[];
  machineNumbers: string[];
  publishedAt: string;
}

export default function ResultsFeed({
  showBackHome = false,
}: {
  showBackHome?: boolean;
}) {
  const [results, setResults] = useState<PublishedResultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState('');

  useEffect(() => {
    let active = true;
    const loadResults = async () => {
      try {
        const res = await fetch('/api/results', { cache: 'no-store' });
        const data = await res.json();
        if (active && res.ok && data.success && Array.isArray(data.results)) {
          setResults(data.results);
        }
      } catch (err) {
        console.error('Failed to fetch draw results:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadResults();
    const interval = setInterval(loadResults, 30000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const filteredResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return results.filter((res) => {
      if (selectedDate && res.date !== selectedDate) return false;
      if (!q) return true;
      return (
        res.drawName.toLowerCase().includes(q) ||
        res.date.includes(q) ||
        res.winningNumbers.join(' ').includes(q)
      );
    });
  }, [results, searchTerm, selectedDate]);

  const todayKey = new Date().toISOString().slice(0, 10);
  const yesterdayKey = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  return (
    <div className="min-h-screen bg-[#0b0b0c] text-zinc-100 flex flex-col px-4 sm:px-6 py-8 max-w-6xl mx-auto w-full space-y-8 selection:bg-yellow-500 selection:text-black">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between border-b border-yellow-500/20 pb-6 gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-extrabold tracking-widest uppercase mb-2">
            <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-ping"></span>
            Verified 5/90 Draws
          </div>
          <h1 className="text-3xl md:text-4xl font-black tracking-tight text-white">
            Latest National Draw Results
          </h1>
          <p className="text-xs md:text-sm text-zinc-400 mt-1">
            Official certified winning numbers and machine ball drops synced across all devices.
          </p>
        </div>

        {showBackHome && (
          <Link
            href="/"
            className="text-xs font-bold px-5 py-2.5 rounded-xl bg-zinc-900 border border-yellow-500/30 text-yellow-400 hover:bg-yellow-500 hover:text-black transition-all duration-300 shadow-lg shadow-yellow-500/10"
          >
            ← Back Home
          </Link>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          placeholder="Search by draw name (e.g., VAG, Monday) or numbers..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="flex-1 px-5 py-3.5 rounded-2xl bg-zinc-950/80 border border-yellow-500/20 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-yellow-400 transition shadow-inner"
        />
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="px-4 py-3.5 rounded-2xl bg-zinc-950/80 border border-yellow-500/20 text-sm text-white focus:outline-none focus:border-yellow-400"
        />
        {selectedDate && (
          <button
            onClick={() => setSelectedDate('')}
            className="px-4 py-3 rounded-2xl bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-300 hover:text-white cursor-pointer"
          >
            Clear Date
          </button>
        )}
      </div>

      <div className="space-y-6">
        {loading ? (
          <div className="text-center py-20 bg-zinc-950/50 border border-yellow-500/15 rounded-3xl text-zinc-400 text-sm">
            Loading latest draw results...
          </div>
        ) : filteredResults.length === 0 ? (
          <div className="text-center py-24 bg-zinc-950/50 border border-yellow-500/15 rounded-3xl text-zinc-500 text-sm space-y-3 backdrop-blur-md">
            <div className="text-3xl">🎫</div>
            <p>No draw results found or published yet.</p>
          </div>
        ) : (
          filteredResults.map((res) => {
            const dayTag =
              res.date === todayKey
                ? 'Today'
                : res.date === yesterdayKey
                ? 'Yesterday'
                : null;

            return (
              <div
                key={res.id}
                className="p-6 md:p-8 rounded-3xl bg-zinc-950/90 border border-yellow-500/25 hover:border-yellow-500/50 transition-all duration-300 shadow-xl shadow-black/60 relative overflow-hidden group space-y-6"
              >
                <div className="absolute -right-20 -top-20 w-48 h-48 bg-yellow-500/5 rounded-full blur-3xl pointer-events-none group-hover:bg-yellow-500/10 transition" />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-900 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center text-yellow-400 font-black text-xs">
                      590
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-black text-white text-lg tracking-wide">
                          {res.drawName}
                        </h2>
                        {dayTag && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                            {dayTag}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-zinc-400 font-medium">
                        Draw Date: {res.date}
                      </span>
                    </div>
                  </div>
                  <span className="self-start sm:self-auto text-[10px] px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-black uppercase tracking-wider shadow-md shadow-yellow-500/20">
                    Official Result
                  </span>
                </div>

                <div className="space-y-3">
                  <span className="text-[11px] font-extrabold text-yellow-400 uppercase tracking-widest flex items-center gap-1.5">
                    <span>⚡</span> Winning Numbers
                  </span>
                  <div className="flex flex-wrap gap-3">
                    {res.winningNumbers.map((num, idx) => (
                      <div
                        key={idx}
                        className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-600 text-black font-black flex items-center justify-center text-base md:text-lg shadow-lg shadow-amber-500/30 border border-yellow-200"
                      >
                        {num}
                      </div>
                    ))}
                  </div>
                </div>

                {res.machineNumbers && res.machineNumbers.some((m) => m && m !== '--') && (
                  <div className="space-y-3 pt-4 border-t border-zinc-900/80">
                    <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                      <span>⚙️</span> Machine Numbers
                    </span>
                    <div className="flex flex-wrap gap-2.5">
                      {res.machineNumbers.map((m, idx) => (
                        <div
                          key={idx}
                          className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 font-bold text-xs md:text-sm flex items-center justify-center shadow-inner"
                        >
                          {m}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
