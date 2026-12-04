'use client';

import { useEffect } from 'react';

export default function WalletRedirectPage() {
  useEffect(() => {
    const query = window.location.search || '';
    window.location.replace(`/customer/wallet${query}`);
  }, []);

  return (
    <div className="min-h-screen bg-black text-zinc-300 flex items-center justify-center text-xs">
      Redirecting to your wallet...
    </div>
  );
}
