import { POST as walletStakePost } from "@/app/api/tickets/wallet-stake/route";
import { POST as withdrawPost } from "@/app/api/wallet/withdraw/route";
import { requireAuth } from "@/lib/auth/rbac";
import { getSession } from "@/lib/auth";
import { TicketBookingService } from "@/services/ticket-booking.service";
import { prisma } from "@/lib/db/prisma";
import { WalletService } from "@/services/wallet.service";

jest.mock("@/lib/auth/rbac", () => ({
  requireAuth: jest.fn(),
}));

jest.mock("@/lib/auth", () => ({
  getSession: jest.fn(),
}));

jest.mock("@/services/ticket-booking.service", () => ({
  TicketBookingService: {
    recordWalletStakeTicket: jest.fn(),
  },
}));

jest.mock("@/services/wallet.service", () => ({
  WalletService: {
    debitWallet: jest.fn(),
  },
}));

jest.mock("@/lib/db/prisma", () => ({
  prisma: {
    financialTransaction: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    wallet: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

describe("Wallet Staking & Withdrawals", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("POST /api/tickets/wallet-stake rejects unauthenticated user", async () => {
    (requireAuth as jest.Mock).mockResolvedValue({
      authorized: false,
      response: new Response(JSON.stringify({ success: false }), { status: 401 }),
    });

    const req = new Request("http://localhost/api/tickets/wallet-stake", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const res = await walletStakePost(req);
    expect(res.status).toBe(401);
  });

  test("POST /api/tickets/wallet-stake returns 400 when wallet balance is insufficient", async () => {
    (requireAuth as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "u1", phoneNumber: "+233242760138", status: "ACTIVE" },
    });
    (TicketBookingService.recordWalletStakeTicket as jest.Mock).mockRejectedValue(
      new Error("INSUFFICIENT_FUNDS")
    );

    const req = new Request("http://localhost/api/tickets/wallet-stake", {
      method: "POST",
      body: JSON.stringify({
        drawName: "Lucky Tuesday",
        gameType: "Direct 2",
        numbers: [7, 8],
        lines: 1,
        stakePerLine: 2,
        finalPayableGhs: 1.6,
        minWin: 440,
        idempotencyKey: "WS-TEST-12345678",
      }),
    });

    const res = await walletStakePost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.errors[0]).toContain("Insufficient wallet balance");
  });

  test("POST /api/tickets/wallet-stake creates ticket and returns bookingCode", async () => {
    (requireAuth as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "u1", phoneNumber: "+233242760138", status: "ACTIVE" },
    });
    (TicketBookingService.recordWalletStakeTicket as jest.Mock).mockResolvedValue({
      ticketId: "t1",
      bookingCode: "BK-WALLET1",
      reference: "WALLET-STAKE-123",
      availableBalanceMinor: 840,
      alreadyExists: false,
    });

    const req = new Request("http://localhost/api/tickets/wallet-stake", {
      method: "POST",
      body: JSON.stringify({
        drawName: "Lucky Tuesday",
        gameType: "Direct 2",
        numbers: [7, 8],
        lines: 1,
        stakePerLine: 2,
        finalPayableGhs: 1.6,
        minWin: 440,
        idempotencyKey: "WS-TEST-12345679",
      }),
    });

    const res = await walletStakePost(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.bookingCode).toBe("BK-WALLET1");
    expect(data.availableBalanceMinor).toBe(840);
  });

  test("POST /api/wallet/withdraw validates MoMo phone format", async () => {
    (getSession as jest.Mock).mockResolvedValue({ userId: "u1" });

    const req = new Request("http://localhost/api/wallet/withdraw", {
      method: "POST",
      body: JSON.stringify({
        amountMinor: 500,
        momoPhone: "123",
        momoProvider: "MTN",
        idempotencyKey: "WD-TEST-12345678",
      }),
    });

    const res = await withdrawPost(req);
    expect(res.status).toBe(422);
  });

  test("POST /api/wallet/withdraw debits wallet atomically on valid request", async () => {
    (getSession as jest.Mock).mockResolvedValue({ userId: "u1" });
    (prisma.financialTransaction.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.$transaction as jest.Mock).mockImplementation(async (cb) => {
      const tx = {
        wallet: {
          findUnique: jest.fn().mockResolvedValue({
            id: "w1",
            status: "ACTIVE",
            currency: "GHS",
            availableBalanceMinor: BigInt(1000),
          }),
          update: jest.fn().mockResolvedValue({
            id: "w1",
            availableBalanceMinor: BigInt(500),
          }),
        },
        financialTransaction: {
          create: jest.fn().mockResolvedValue({ id: "tx-1" }),
        },
        ledgerEntry: {
          create: jest.fn().mockResolvedValue({ id: "le-1" }),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: "al-1" }),
        },
      };
      return cb(tx);
    });

    const prevKey = process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_SECRET_KEY;

    const req = new Request("http://localhost/api/wallet/withdraw", {
      method: "POST",
      body: JSON.stringify({
        amountMinor: 500,
        momoPhone: "0242760138",
        momoProvider: "MTN",
        idempotencyKey: "WD-TEST-12345679",
      }),
    });

    const res = await withdrawPost(req);
    process.env.PAYSTACK_SECRET_KEY = prevKey;

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.wallet.availableBalanceMinor).toBe(500);
  });
});
