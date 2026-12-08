'use client';

import { useCallback, useEffect, useState } from 'react';

interface AdminUserItem {
  id: string;
  phoneNumber: string;
  email: string | null;
  name: string;
  status: string;
  isLocked: boolean;
  walletBalance: number;
  ticketCount: number;
  createdAt: string;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUserItem | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        setErrorMsg('Admin login required to manage users.');
        return;
      }

      if (data.success && Array.isArray(data.users)) {
        setUsers(data.users);
      }
    } catch (e) {
      console.error('Failed to load users from API:', e);
      setErrorMsg('Failed to load registered players.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleUnlockUser = async (userId: string) => {
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'UNLOCK' }),
      });
      if (res.ok) {
        await fetchUsers();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteUser = async (user: AdminUserItem) => {
    if (
      !confirm(
        `Delete account ${user.phoneNumber}? That phone number will be able to register again.`
      )
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data?.errors?.[0] || 'Could not delete user.');
        return;
      }
      setIsModalOpen(false);
      await fetchUsers();
    } catch {
      alert('Failed to delete user.');
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = searchTerm.toLowerCase();
    return (
      u.phoneNumber.toLowerCase().includes(q) ||
      u.name.toLowerCase().includes(q) ||
      (u.email && u.email.toLowerCase().includes(q)) ||
      u.id.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 relative z-10 max-w-7xl mx-auto p-6 text-white">
      <div className="border-b border-yellow-500/20 pb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-[10px] font-extrabold tracking-widest uppercase mb-2">
            <span>👥</span> User Directory
          </div>
          <h2 className="text-3xl font-black tracking-tight text-white">User Management</h2>
          <p className="text-xs text-zinc-400 mt-1">
            View registered phone numbers, unlock locked accounts, or delete an account to allow re-registration.
          </p>
        </div>

        <div className="w-full sm:w-72">
          <input
            type="text"
            placeholder="Search by phone, name, or ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-2xl bg-zinc-900 border border-yellow-500/20 px-4 py-3 text-xs text-white font-bold focus:outline-none focus:border-yellow-400 shadow-inner"
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300 font-bold flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <a
            href="/auth/login?from=/admin/users"
            className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-black uppercase text-[11px]"
          >
            Sign In as Admin
          </a>
        </div>
      )}

      <div className="bg-zinc-950/90 border border-yellow-500/30 rounded-3xl p-6 shadow-2xl overflow-x-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-black uppercase tracking-wider text-yellow-400">Registered Players</h3>
          <span className="text-xs font-bold text-zinc-400">
            Total Users: <strong className="text-white">{filteredUsers.length}</strong>
          </span>
        </div>

        {loading ? (
          <div className="py-12 text-center text-zinc-500 text-xs font-bold">Loading registered users...</div>
        ) : filteredUsers.length === 0 ? (
          <div className="py-12 text-center text-zinc-500 text-xs font-bold">No registered users found.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-900 text-yellow-400 font-extrabold uppercase tracking-wider">
                <th className="py-4 px-4">Phone Number</th>
                <th className="py-4 px-4">Player / Name</th>
                <th className="py-4 px-4">Tickets</th>
                <th className="py-4 px-4">Wallet Balance</th>
                <th className="py-4 px-4">Status</th>
                <th className="py-4 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="hover:bg-zinc-900/40 transition">
                  <td className="py-4 px-4 font-mono font-black text-yellow-400">{u.phoneNumber}</td>
                  <td className="py-4 px-4 font-bold text-white">{u.name}</td>
                  <td className="py-4 px-4 font-bold text-zinc-300">{u.ticketCount}</td>
                  <td className="py-4 px-4 font-black text-amber-400">GH₵ {u.walletBalance.toFixed(2)}</td>
                  <td className="py-4 px-4">
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold text-[10px] border ${
                        u.isLocked || u.status === 'LOCKED'
                          ? 'bg-red-500/10 text-red-400 border-red-500/30'
                          : 'bg-green-500/10 text-green-400 border-green-500/30'
                      }`}
                    >
                      {u.isLocked ? 'LOCKED' : u.status}
                    </span>
                  </td>
                  <td className="py-4 px-4 text-right">
                    <div className="flex items-center justify-end gap-3">
                      {(u.isLocked || u.status === 'LOCKED') && (
                        <button
                          onClick={() => handleUnlockUser(u.id)}
                          className="text-emerald-400 hover:text-emerald-300 font-bold underline cursor-pointer"
                        >
                          Unlock
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setSelectedUser(u);
                          setIsModalOpen(true);
                        }}
                        className="text-yellow-400 hover:text-yellow-300 font-bold underline cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        onClick={() => handleDeleteUser(u)}
                        className="text-red-400 hover:text-red-300 font-bold underline cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {isModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-yellow-500/35 rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-6">
            <div className="flex items-center justify-between border-b border-zinc-900 pb-4">
              <div>
                <span className="text-[10px] font-extrabold text-yellow-400 uppercase tracking-widest bg-yellow-500/10 px-2.5 py-1 rounded-full border border-yellow-500/30">
                  Player Account
                </span>
                <h3 className="text-xl font-black text-white mt-2">{selectedUser.phoneNumber}</h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs bg-zinc-900/60 p-4 rounded-2xl border border-zinc-800">
              <div>
                <span className="text-zinc-500 uppercase block font-semibold">Phone</span>
                <span className="font-mono text-yellow-400 font-bold">{selectedUser.phoneNumber}</span>
              </div>
              <div>
                <span className="text-zinc-500 uppercase block font-semibold">Status</span>
                <span className="text-green-400 font-bold">{selectedUser.status}</span>
              </div>
              <div>
                <span className="text-zinc-500 uppercase block font-semibold">Tickets Placed</span>
                <span className="text-white font-bold">{selectedUser.ticketCount}</span>
              </div>
              <div>
                <span className="text-zinc-500 uppercase block font-semibold">Wallet Balance</span>
                <span className="text-amber-400 font-black">GH₵ {selectedUser.walletBalance.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-zinc-500 uppercase block font-semibold">Joined</span>
                <span className="text-white font-medium">
                  {new Date(selectedUser.createdAt).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-between">
              <button
                onClick={() => handleDeleteUser(selectedUser)}
                className="px-4 py-2.5 bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 font-black text-xs uppercase rounded-xl transition cursor-pointer"
              >
                Delete Account
              </button>
              <button
                onClick={() => setIsModalOpen(false)}
                className="px-6 py-2.5 bg-yellow-400 hover:bg-yellow-300 text-black font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
