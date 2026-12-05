import crypto from "crypto";
import {
  buildCustomerPaystackEmail,
  mapMomoProviderToPaystack,
  normalizeGhanaMomoPhone,
  verifyPaystackWebhookSignature,
} from "@/lib/payments/paystack";
import { POST as paystackWebhookPost } from "@/app/api/webhooks/paystack/route";
import { POST as paymentWebhookPost } from "@/app/api/webhooks/payment/route";
import { POST as depositPost } from "@/app/api/wallet/deposit/route";
import { POST as verifyPost } from "@/app/api/wallet/verify/route";
import { POST as momoChargePost } from "@/app/api/payments/momo/charge/route";
import { POST as momoSubmitOtpPost } from "@/app/api/payments/momo/submit-otp/route";
import { PaystackDepositService } from "@/services/paystack-deposit.service";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

jest.mock("@/lib/auth/rbac", () => ({
  requireAuth: jest.fn(),
}));

jest.mock("@/services/paystack-deposit.service", () => ({
  PaystackDepositService: {
    completeDeposit: jest.fn(),
  },
}));

jest.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    wallet: {
      upsert: jest.fn(),
    },
    financialTransaction: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    deposit: {
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const TEST_SECRET = "sk_test_unit_test_secret_123456";

function signPayload(body: string, secret = TEST_SECRET): string {
  return crypto.createHmac("sha512", secret).update(body).digest("hex");
}

describe("Paystack Live Integration Unit Tests", () => {
  const originalSecret = process.env.PAYSTACK_SECRET_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PAYSTACK_SECRET_KEY = TEST_SECRET;
  });

  afterAll(() => {
    process.env.PAYSTACK_SECRET_KEY = originalSecret;
    global.fetch = originalFetch;
  });

  describe("Paystack helpers", () => {
    test("verifyPaystackWebhookSignature validates HMAC-SHA512 signatures", () => {
      const body = JSON.stringify({ event: "charge.success", data: { reference: "ref-1" } });
      const validSig = signPayload(body);

      expect(verifyPaystackWebhookSignature(body, validSig)).toBe(true);
      expect(verifyPaystackWebhookSignature(body, "invalid-sig")).toBe(false);
      expect(verifyPaystackWebhookSignature(body, null)).toBe(false);
    });

    test("buildCustomerPaystackEmail prefers user email and falls back to phone email", () => {
      expect(buildCustomerPaystackEmail("+233241234567", "player@example.com")).toBe(
        "player@example.com"
      );
      expect(buildCustomerPaystackEmail("+233241234567", null)).toBe(
        "233241234567@players.genzlotto.com"
      );
    });
  });

  describe("Webhook handlers (/api/webhooks/paystack & /api/webhooks/payment)", () => {
    test("rejects missing or invalid x-paystack-signature with 401", async () => {
      const body = JSON.stringify({ event: "charge.success", data: {} });
      const req = new Request("https://gen-z-lotto-bup3.vercel.app/api/webhooks/paystack", {
        method: "POST",
        headers: { "x-paystack-signature": "bad-signature" },
        body,
      });

      const res = await paystackWebhookPost(req);
      expect(res.status).toBe(401);
      expect(PaystackDepositService.completeDeposit).not.toHaveBeenCalled();
    });

    test("processes charge.success idempotently on /api/webhooks/paystack", async () => {
      (PaystackDepositService.completeDeposit as jest.Mock)
        .mockResolvedValueOnce({
          alreadyProcessed: false,
          transactionId: "tx-1",
          reference: "PAYSTACK-DEP-123",
          amountMinor: 200n,
          availableBalanceMinor: 200n,
        })
        .mockResolvedValueOnce({
          alreadyProcessed: true,
          transactionId: "tx-1",
          reference: "PAYSTACK-DEP-123",
          amountMinor: 200n,
          availableBalanceMinor: 200n,
        });

      const body = JSON.stringify({
        event: "charge.success",
        data: {
          id: 998877,
          status: "success",
          reference: "PAYSTACK-DEP-123",
          amount: 200,
          currency: "GHS",
          channel: "mobile_money",
          metadata: { userId: "user-1" },
        },
      });
      const sig = signPayload(body);

      const res1 = await paystackWebhookPost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/webhooks/paystack", {
          method: "POST",
          headers: { "x-paystack-signature": sig },
          body,
        })
      );
      const data1 = await res1.json();

      expect(res1.status).toBe(200);
      expect(data1.alreadyProcessed).toBe(false);

      const res2 = await paymentWebhookPost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/webhooks/payment", {
          method: "POST",
          headers: { "x-paystack-signature": sig },
          body,
        })
      );
      const data2 = await res2.json();

      expect(res2.status).toBe(200);
      expect(data2.alreadyProcessed).toBe(true);
      expect(PaystackDepositService.completeDeposit).toHaveBeenCalledTimes(2);
    });
  });

  describe("POST /api/wallet/deposit", () => {
    test("rejects amounts below 100 pesewas (GH₵ 1.00)", async () => {
      (requireAuth as jest.Mock).mockResolvedValueOnce({
        authorized: true,
        user: { id: "user-1", status: "ACTIVE", phoneNumber: "+233241234567" },
      });

      const res = await depositPost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/wallet/deposit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amountMinor: 50 }),
        })
      );

      expect(res.status).toBe(422);
    });

    test("initializes Paystack checkout and returns authorizationUrl", async () => {
      (requireAuth as jest.Mock).mockResolvedValueOnce({
        authorized: true,
        user: { id: "user-1", status: "ACTIVE", phoneNumber: "+233241234567" },
      });
      (prisma.financialTransaction.findFirst as jest.Mock).mockResolvedValueOnce(null);
      (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce({
        email: null,
        phoneNumber: "+233241234567",
      });
      (prisma.$transaction as jest.Mock).mockImplementationOnce(async (cb: any) =>
        cb({
          wallet: {
            upsert: jest.fn().mockResolvedValue({ id: "wallet-1", status: "ACTIVE" }),
          },
          financialTransaction: {
            create: jest.fn().mockResolvedValue({ id: "tx-1" }),
          },
          deposit: {
            create: jest.fn().mockResolvedValue({ id: "dep-1" }),
          },
        })
      );
      (prisma.financialTransaction.update as jest.Mock).mockResolvedValueOnce({});

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            authorization_url: "https://checkout.paystack.com/test123",
            access_code: "access_test123",
            reference: "PAYSTACK-DEP-TEST",
          },
        }),
      } as any);

      const res = await depositPost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/wallet/deposit", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "gen-z-lotto-bup3.vercel.app",
          },
          body: JSON.stringify({ amountMinor: 200, idempotencyKey: "idem-key-12345" }),
        })
      );
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.authorizationUrl).toBe("https://checkout.paystack.com/test123");
      expect(global.fetch).toHaveBeenCalledWith(
        "https://api.paystack.co/transaction/initialize",
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  describe("POST /api/wallet/verify", () => {
    test("verifies Paystack transaction and delegates to PaystackDepositService", async () => {
      (requireAuth as jest.Mock).mockResolvedValueOnce({
        authorized: true,
        user: { id: "user-1", status: "ACTIVE", phoneNumber: "+233241234567" },
      });

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            id: 555111,
            status: "success",
            reference: "PAYSTACK-DEP-123",
            amount: 200,
            currency: "GHS",
            channel: "mobile_money",
            metadata: { userId: "user-1" },
          },
        }),
      } as any);

      (PaystackDepositService.completeDeposit as jest.Mock).mockResolvedValueOnce({
        alreadyProcessed: false,
        transactionId: "tx-1",
        reference: "PAYSTACK-DEP-123",
        amountMinor: 200n,
        availableBalanceMinor: 200n,
      });

      const res = await verifyPost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/wallet/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reference: "PAYSTACK-DEP-123" }),
        })
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.wallet.availableBalanceMinor).toBe(200);
      expect(PaystackDepositService.completeDeposit).toHaveBeenCalledWith(
        expect.objectContaining({
          reference: "PAYSTACK-DEP-123",
          amountMinor: 200n,
          currency: "GHS",
          expectedUserId: "user-1",
        })
      );
    });
  });

  describe("Direct Paystack Mobile Money (/api/payments/momo/*)", () => {
    test("normalizes Ghana phone numbers and maps provider codes", () => {
      expect(normalizeGhanaMomoPhone("0544893582")).toBe("0544893582");
      expect(normalizeGhanaMomoPhone("+233544893582")).toBe("0544893582");
      expect(normalizeGhanaMomoPhone("233242760138")).toBe("0242760138");
      expect(() => normalizeGhanaMomoPhone("12345")).toThrow("INVALID_MOMO_PHONE");

      expect(mapMomoProviderToPaystack("MTN")).toBe("mtn");
      expect(mapMomoProviderToPaystack("Telecel")).toBe("vod");
      expect(mapMomoProviderToPaystack("AT")).toBe("atl");
    });

    test("POST /api/payments/momo/charge triggers Paystack /charge and returns pay_offline", async () => {
      (requireAuth as jest.Mock).mockResolvedValueOnce({
        authorized: true,
        user: { id: "user-1", status: "ACTIVE", phoneNumber: "+233544893582" },
      });
      (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce({
        email: null,
        phoneNumber: "+233544893582",
      });
      (prisma.$transaction as jest.Mock).mockImplementationOnce(async (cb: any) =>
        cb({
          wallet: {
            upsert: jest.fn().mockResolvedValue({ id: "wallet-1", status: "ACTIVE" }),
          },
          financialTransaction: {
            create: jest.fn().mockResolvedValue({ id: "tx-momo-1" }),
          },
          deposit: {
            create: jest.fn().mockResolvedValue({ id: "dep-momo-1" }),
          },
        })
      );

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          message: "Charge attempted",
          data: {
            reference: "PAYSTACK-MOMO-TEST",
            status: "pay_offline",
            display_text: "Please complete authorization process on your mobile phone",
          },
        }),
      } as any);

      const res = await momoChargePost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/payments/momo/charge", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            phone: "0544893582",
            provider: "MTN",
            amountMinor: 200,
          }),
        })
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.status).toBe("pay_offline");
      expect(global.fetch).toHaveBeenCalledWith(
        "https://api.paystack.co/charge",
        expect.objectContaining({ method: "POST" })
      );
    });

    test("POST /api/payments/momo/submit-otp submits OTP to Paystack", async () => {
      (requireAuth as jest.Mock).mockResolvedValueOnce({
        authorized: true,
        user: { id: "user-1", status: "ACTIVE", phoneNumber: "+233544893582" },
      });
      (prisma.financialTransaction.findUnique as jest.Mock).mockResolvedValueOnce({
        actorId: "user-1",
        amountMinor: 200n,
      });

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            reference: "PAYSTACK-MOMO-TEST",
            status: "pay_offline",
            display_text: "Enter your MoMo PIN on your phone",
          },
        }),
      } as any);

      const res = await momoSubmitOtpPost(
        new Request("https://gen-z-lotto-bup3.vercel.app/api/payments/momo/submit-otp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            reference: "PAYSTACK-MOMO-TEST",
            otp: "123456",
          }),
        })
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.status).toBe("pay_offline");
      expect(global.fetch).toHaveBeenCalledWith(
        "https://api.paystack.co/charge/submit_otp",
        expect.objectContaining({ method: "POST" })
      );
    });
  });
});
