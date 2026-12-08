'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';

interface ChatMessageItem {
  id: string;
  senderRole: 'CUSTOMER' | 'ADMIN' | string;
  senderLabel: string | null;
  message: string;
  createdAt: string;
}

const QUICK_PROMPTS = [
  'Help with my ticket',
  'Wallet deposit / withdrawal',
  'How do I claim winnings?',
];

export default function CustomerLiveChat() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadChat = useCallback(async (markRead: boolean) => {
    try {
      const res = await fetch(`/api/chat${markRead ? '?markRead=1' : ''}`, {
        cache: 'no-store',
      });
      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }
      const data = await res.json();
      if (res.ok && data.success) {
        setUnauthorized(false);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setUnreadCount(Number(data.unreadCount || 0));
      }
    } catch {
      // Silent retry on background poll
    }
  }, []);

  useEffect(() => {
    loadChat(isOpen);
    const interval = setInterval(
      () => loadChat(isOpen),
      isOpen ? 4000 : 15000
    );
    return () => clearInterval(interval);
  }, [isOpen, loadChat]);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed }),
      });

      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data?.errors?.[0] || 'Could not send message.');
        return;
      }

      setInput('');
      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      } else {
        await loadChat(true);
      }
    } catch {
      setErrorMsg('Network error sending message.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessage(input);
  };

  return (
    <div className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50">
      {isOpen && (
        <div className="mb-3 w-[340px] sm:w-[380px] max-w-[calc(100vw-2rem)] h-[460px] max-h-[70vh] rounded-3xl bg-zinc-950/95 backdrop-blur-xl border border-amber-500/40 shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 bg-gradient-to-r from-amber-500/20 via-zinc-900 to-zinc-950 border-b border-amber-500/25 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <div>
                <div className="text-xs font-black text-white uppercase tracking-wider">
                  Gen Z Support Live Chat
                </div>
                <div className="text-[10px] text-zinc-400">
                  Direct help from our admin team
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-xs font-black cursor-pointer"
              aria-label="Close Live Chat"
            >
              ✕
            </button>
          </div>

          {unauthorized ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="text-2xl">💬</div>
              <p className="text-xs text-zinc-300 font-semibold">
                Sign in with your account to chat live with Gen Z Lotto support.
              </p>
              <Link
                href="/auth/login"
                onClick={() => setIsOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase"
              >
                Sign In to Chat →
              </Link>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.length === 0 ? (
                  <div className="space-y-3 text-center py-6">
                    <p className="text-xs text-zinc-400">
                      Send us a message anytime. An admin will reply shortly!
                    </p>
                    <div className="flex flex-wrap gap-1.5 justify-center">
                      {QUICK_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => sendMessage(prompt)}
                          className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-amber-500/30 text-amber-300 text-[11px] font-bold hover:bg-zinc-800 cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((m) => {
                    const isCustomer = m.senderRole === 'CUSTOMER';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${
                          isCustomer ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            isCustomer
                              ? 'bg-amber-400 text-black font-semibold rounded-br-sm'
                              : 'bg-zinc-900 border border-emerald-500/30 text-zinc-100 rounded-bl-sm'
                          }`}
                        >
                          {!isCustomer && (
                            <div className="text-[10px] font-black text-emerald-400 uppercase mb-0.5">
                              Admin Support
                            </div>
                          )}
                          <div className="whitespace-pre-wrap break-words">
                            {m.message}
                          </div>
                        </div>
                        <span className="text-[9px] text-zinc-500 mt-1 px-1">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {errorMsg && (
                <div className="px-4 py-1.5 bg-red-500/10 border-t border-red-500/30 text-[11px] text-red-300 font-semibold">
                  {errorMsg}
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="p-3 border-t border-zinc-900 bg-zinc-950 flex items-center gap-2"
              >
                <input
                  type="text"
                  placeholder="Type your message..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  className="flex-1 rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="px-4 py-2.5 rounded-xl bg-amber-400 text-black font-black text-xs uppercase hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  {sending ? '...' : 'Send'}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="relative flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-amber-400 via-yellow-500 to-amber-500 text-black font-black text-xs uppercase tracking-wider shadow-xl shadow-amber-500/30 hover:opacity-95 transition cursor-pointer"
      >
        <span className="text-base">💬</span>
        <span className="hidden sm:inline">Live Chat</span>
        {unreadCount > 0 && !isOpen && (
          <span className="ml-0.5 px-2 py-0.5 rounded-full bg-emerald-500 text-black text-[10px] font-black">
            {unreadCount}
          </span>
        )}
      </button>
    </div>
  );
}
