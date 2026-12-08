import { POST as walletStakePost } from "@/app/api/tickets/wallet-stake/route";
import { POST as withdrawPost } from "@/app/api/wallet/withdraw/route";
import { POST as pinPost } from "@/app/api/wallet/pin/route";
import { POST as payoutPost } from "@/app/api/admin/tickets/[id]/payout/route";
import { requireAuth, requireRole } from "@/lib/auth/rbac";
import { getSession } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { TicketBookingService } from "@/services/ticket-booking.service";
import { prisma } from "@/lib/db/prisma";

jest.mock("@/lib/auth/rbac", () => ({
  requireAuth: jest.fn(),
  requireRole: jest.fn(),
}));

jest.mock("@/lib/auth", () => ({
  getSession: jest.fn(),
}));

jest.mock("@/lib/auth/password", () => ({
  hashPassword: jest.fn(),
  verifyPassword: jest.fn(),
}));

jest.mock("@/services/ticket-booking.service", () => ({
  TicketBookingService: {
    recordWalletStakeTicket: jest.fn(),
  },
}));

jest.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    ticket: {
      findUnique: jest.fn(),
    },
    financialTransaction: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    wallet: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

describe("Wallet Staking, PIN Security, Withdrawals & Winner Wallet Payout", () => {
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

  test("POST /api/wallet/pin rejects wrong account password and saves hashed PIN on match", async () => {
    (requireAuth as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "u1", phoneNumber: "+233242760138", status: "ACTIVE" },
    });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: "u1",
      passwordHash: "hashed-pw",
      phoneNumber: "+233242760138",
    });
    (verifyPassword as jest.Mock).mockResolvedValueOnce(false);

    const badReq = new Request("http://localhost/api/wallet/pin", {
      method: "POST",
      body: JSON.stringify({ pin: "1234", accountPassword: "wrong" }),
    });
    const badRes = await pinPost(badReq);
    expect(badRes.status).toBe(403);

    (verifyPassword as jest.Mock).mockResolvedValueOnce(true);
    (hashPassword as jest.Mock).mockResolvedValue("argon2-pin-hash");
    (prisma.wallet.upsert as jest.Mock).mockResolvedValue({ id: "w1" });

    const okReq = new Request("http://localhost/api/wallet/pin", {
      method: "POST",
      body: JSON.stringify({ pin: "4829", accountPassword: "correct" }),
    });
    const okRes = await pinPost(okReq);
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.hasPin).toBe(true);
  });

  test("POST /api/wallet/withdraw enforces Wallet PIN and rejects missing/wrong PIN", async () => {
    (getSession as jest.Mock).mockResolvedValue({ userId: "u1" });
    (prisma.wallet.findUnique as jest.Mock).mockResolvedValue({
      id: "w1",
      status: "ACTIVE",
      pinHash: null,
      pinFailedAttempts: 0,
      pinLockedUntil: null,
    });

    const noPinReq = new Request("http://localhost/api/wallet/withdraw", {
      method: "POST",
      body: JSON.stringify({
        amountMinor: 500,
        pin: "4829",
        momoPhone: "0242760138",
        momoProvider: "MTN",
        idempotencyKey: "WD-TEST-12345670",
      }),
    });
    const noPinRes = await withdrawPost(noPinReq);
    expect(noPinRes.status).toBe(403);
    const noPinData = await noPinRes.json();
    expect(noPinData.code).toBe("PIN_NOT_SET");

    (prisma.wallet.findUnique as jest.Mock).mockResolvedValue({
      id: "w1",
      status: "ACTIVE",
      pinHash: "argon2-pin-hash",
      pinFailedAttempts: 0,
      pinLockedUntil: null,
    });
    (verifyPassword as jest.Mock).mockResolvedValueOnce(false);

    const wrongPinReq = new Request("http://localhost/api/wallet/withdraw", {
      method: "POST",
      body: JSON.stringify({
        amountMinor: 500,
        pin: "4829",
        momoPhone: "0242760138",
        momoProvider: "MTN",
        idempotencyKey: "WD-TEST-12345670",
      }),
    });

    const wrongPinRes = await withdrawPost(wrongPinReq);
    expect(wrongPinRes.status).toBe(403);
    expect(prisma.wallet.update).toHaveBeenCalledTimes(1);
  });

  test("POST /api/wallet/withdraw debits wallet atomically when PIN is valid", async () => {
    (getSession as jest.Mock).mockResolvedValue({ userId: "u1" });
    (prisma.wallet.findUnique as jest.Mock).mockResolvedValue({
      id: "w1",
      status: "ACTIVE",
      pinHash: "argon2-pin-hash",
      pinFailedAttempts: 0,
      pinLockedUntil: null,
    });
    (verifyPassword as jest.Mock).mockResolvedValueOnce(true);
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
        pin: "4829",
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

  test("POST /api/admin/tickets/[id]/payout mode=wallet credits winner wallet atomically", async () => {
    (requireRole as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "admin-1", phoneNumber: "+233544893582", status: "ACTIVE" },
    });
    (prisma.ticket.findUnique as jest.Mock).mockResolvedValue({
      id: "t-win",
      bookingCode: "BK-WIN999",
      status: "WON",
      potentialPayout: BigInt(44000),
      user: {
        id: "u-win",
        phoneNumber: "+233242760138",
        profile: { fullName: "Winner" },
      },
      lines: [
        {
          id: "l-win",
          numbers: {
            wonAmountGhs: 440,
            drawName: "Lucky Tuesday",
            payoutTransferred: false,
          },
        },
      ],
    });
    (prisma.financialTransaction.findFirst as jest.Mock).mockResolvedValue(null);

    const mockWalletUpdate = jest.fn().mockResolvedValue({ id: "w-win" });
    const mockLedgerCreate = jest.fn().mockResolvedValue({ id: "le-win" });

    (prisma.$transaction as jest.Mock).mockImplementation(async (cb) => {
      const tx = {
        wallet: {
          upsert: jest.fn().mockResolvedValue({ id: "w-win", status: "ACTIVE" }),
          update: mockWalletUpdate,
        },
        ticketLine: { update: jest.fn() },
        financialTransaction: {
          create: jest.fn().mockResolvedValue({ id: "ft-win" }),
        },
        ledgerEntry: { create: mockLedgerCreate },
        auditLog: { create: jest.fn() },
      };
      return cb(tx);
    });

    const req = new Request("http://localhost/api/admin/tickets/t-win/payout", {
      method: "POST",
      body: JSON.stringify({ mode: "wallet" }),
    });
    const res = await payoutPost(req, { params: Promise.resolve({ id: "t-win" }) });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.mode).toBe("wallet");
    expect(mockWalletUpdate).toHaveBeenCalledTimes(1);
    expect(mockLedgerCreate).toHaveBeenCalledTimes(1);
  });
});
