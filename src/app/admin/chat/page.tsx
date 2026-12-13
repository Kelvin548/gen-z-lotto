'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FloatingBubbles from '@/components/FloatingBubbles';

interface ChatThread {
  userId: string;
  phoneNumber: string;
  fullName: string | null;
  lastMessage: string;
  lastSenderRole: string;
  lastMessageAt: string;
  unreadCount: number;
}

interface ChatMessageItem {
  id: string;
  senderRole: string;
  senderLabel: string | null;
  message: string;
  createdAt: string;
}

const QUICK_REPLIES = [
  'Hello! How can we help you today?',
  'Your ticket has been staked and confirmed ✓',
  'Your Mobile Money payout has been sent!',
  'Please share your booking code so we can check.',
];

export default function AdminLiveChatPage() {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeUserId, setActiveUserId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadInbox = useCallback(async (selectedId?: string) => {
    try {
      const targetId = selectedId ?? activeUserId;
      const query = targetId ? `?userId=${encodeURIComponent(targetId)}` : '';
      const res = await fetch(`/api/admin/chat${query}`, { cache: 'no-store' });

      if (res.status === 401 || res.status === 403) {
        setErrorMsg('Admin sign-in required to view live support chats.');
        return;
      }

      const data = await res.json();
      if (res.ok && data.success) {
        setErrorMsg('');
        const nextThreads: ChatThread[] = Array.isArray(data.threads)
          ? data.threads
          : [];
        setThreads(nextThreads);

        if (!targetId && nextThreads.length > 0) {
          setActiveUserId(nextThreads[0].userId);
        } else if (Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      }
    } catch {
      setErrorMsg('Failed to load live chat inbox.');
    } finally {
      setLoading(false);
    }
  }, [activeUserId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramUserId = params.get('userId')?.trim() || '';
    const paramBookingCode = params.get('bookingCode')?.trim() || '';
    if (paramUserId) {
      setActiveUserId(paramUserId);
    }
    if (paramBookingCode) {
      setReplyText(
        `Hello! Regarding your winning ticket ${paramBookingCode}, `
      );
    }
  }, []);

  useEffect(() => {
    loadInbox(activeUserId);
    const interval = setInterval(() => loadInbox(activeUserId), 4000);
    return () => clearInterval(interval);
  }, [activeUserId, loadInbox]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeUserId]);

  const filteredThreads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.phoneNumber.toLowerCase().includes(q) ||
        (t.fullName && t.fullName.toLowerCase().includes(q)) ||
        t.lastMessage.toLowerCase().includes(q)
    );
  }, [threads, searchTerm]);

  const activeThread = useMemo(
    () => threads.find((t) => t.userId === activeUserId) || null,
    [threads, activeUserId]
  );

  const handleSendReply = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || !activeUserId || sending) return;

    setSending(true);
    try {
      const res = await fetch('/api/admin/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: activeUserId, message: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data?.errors?.[0] || 'Failed to send reply.');
        return;
      }
      setReplyText('');
      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      }
      await loadInbox(activeUserId);
    } catch {
      alert('Network error sending reply.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6 relative z-10 max-w-7xl mx-auto p-4 sm:p-6 text-white">
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden opacity-40">
        <FloatingBubbles />
      </div>

      <div className="border-b border-yellow-500/20 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-extrabold tracking-widest uppercase mb-1.5">
            <span>💬</span> Customer Support Desk
          </div>
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Live Chat Inbox
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Respond to player questions about stakes, wallet deposits, withdrawals, and winning payouts.
          </p>
        </div>
        <button
          onClick={() => loadInbox(activeUserId)}
          className="px-4 py-2.5 rounded-xl bg-zinc-900 border border-yellow-500/30 text-yellow-400 text-xs font-black hover:bg-zinc-800 cursor-pointer self-start sm:self-auto"
        >
          ↻ Refresh
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs font-bold text-red-300 relative z-10">
          {errorMsg}
        </div>
      )}

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[540px]">
        <div className="lg:col-span-4 bg-zinc-950/90 backdrop-blur-xl border border-yellow-500/25 rounded-3xl p-4 flex flex-col space-y-3">
          <input
            type="text"
            placeholder="Search customer phone or message..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-amber-400"
          />

          <div className="flex-1 overflow-y-auto space-y-2 max-h-[460px]">
            {loading ? (
              <p className="text-xs text-zinc-500 text-center py-8">Loading chats...</p>
            ) : filteredThreads.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-8">
                No customer chat messages yet.
              </p>
            ) : (
              filteredThreads.map((thread) => {
                const isSelected = thread.userId === activeUserId;
                return (
                  <button
                    key={thread.userId}
                    type="button"
                    onClick={() => setActiveUserId(thread.userId)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                      isSelected
                        ? 'bg-amber-400/15 border-amber-400/60'
                        : 'bg-zinc-900/60 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-white truncate">
                        {thread.fullName
                          ? `${thread.fullName} (${thread.phoneNumber})`
                          : thread.phoneNumber}
                      </span>
                      {thread.unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-black text-[10px] font-black shrink-0">
                          {thread.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate mt-1">
                      {thread.lastSenderRole === 'ADMIN' ? 'You: ' : ''}
                      {thread.lastMessage}
                    </p>
                    <span className="text-[10px] text-zinc-500 mt-1 block">
                      {new Date(thread.lastMessageAt).toLocaleString()}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-8 bg-zinc-950/90 backdrop-blur-xl border border-yellow-500/25 rounded-3xl flex flex-col overflow-hidden min-h-[500px]">
          {!activeThread ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-xs text-zinc-500">
              Select a customer conversation on the left to view messages and reply.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between bg-zinc-900/40">
                <div>
                  <div className="text-sm font-black text-white">
                    {activeThread.fullName
                      ? `${activeThread.fullName} — ${activeThread.phoneNumber}`
                      : activeThread.phoneNumber}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Customer Live Support Thread
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[380px]">
                {messages.map((m) => {
                  const isAdmin = m.senderRole === 'ADMIN';
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${
                        isAdmin ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed ${
                          isAdmin
                            ? 'bg-amber-400 text-black font-semibold rounded-br-sm'
                            : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-bl-sm'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-black uppercase mb-0.5 ${
                            isAdmin ? 'text-black/70' : 'text-amber-400'
                          }`}
                        >
                          {isAdmin ? 'Admin Support' : activeThread.phoneNumber}
                        </div>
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
                })}
                <div ref={bottomRef} />
              </div>

              <div className="px-4 py-2 border-t border-zinc-900 flex flex-wrap gap-1.5 bg-zinc-950">
                {QUICK_REPLIES.map((qr) => (
                  <button
                    key={qr}
                    type="button"
                    onClick={() => handleSendReply(qr)}
                    className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-300 hover:border-amber-400/50 hover:text-amber-300 cursor-pointer"
                  >
                    {qr}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendReply(replyText);
                }}
                className="p-4 border-t border-zinc-900 flex items-center gap-2 bg-zinc-950"
              >
                <input
                  type="text"
                  placeholder="Write a reply to customer..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  className="flex-1 rounded-xl bg-zinc-900 border border-zinc-800 px-4 py-3 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="px-5 py-3 rounded-xl bg-amber-400 text-black font-black text-xs uppercase hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  {sending ? 'Sending...' : 'Send Reply'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
