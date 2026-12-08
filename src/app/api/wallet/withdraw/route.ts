import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  LedgerEntryDirection,
  Prisma,
  WalletStatus,
} from "@prisma/client";
import { getSession } from "@/lib/auth";
import { verifyPassword } from "@/lib/auth/password";
import { prisma } from "@/lib/db/prisma";
import {
  normalizeGhanaMomoPhone,
  transferPaystackMobileMoney,
} from "@/lib/payments/paystack";

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;

const WithdrawSchema = z.object({
  amountMinor: z
    .number()
    .int({ message: "amountMinor must be an integer." })
    .min(100, { message: "Minimum withdrawal is GH₵ 1.00 (100 pesewas)." }),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Enter your 4 to 6 digit Wallet PIN."),
  momoPhone: z.string().trim().min(9).max(20).optional(),
  momoProvider: z.string().trim().min(2).max(20).optional(),
  idempotencyKey: z
    .string()
    .min(8, { message: "Idempotency key must be at least 8 characters long." })
    .max(128, { message: "Idempotency key is too long." }),
});

export async function POST(request: Request) {
  try {
    const session = await getSession();

    if (!session || !session.userId) {
      return NextResponse.json(
        { success: false, errors: ["Unauthorized. Please log in."] },
        { status: 401 }
      );
    }

    const userId = session.userId;

    const body = await request.json().catch(() => null);
    const parseResult = WithdrawSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parseResult.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const { amountMinor, pin, momoPhone, momoProvider, idempotencyKey } =
      parseResult.data;

    let normalizedPhone: string | null = null;
    if (momoPhone) {
      try {
        normalizedPhone = normalizeGhanaMomoPhone(momoPhone);
      } catch (err) {
        return NextResponse.json(
          {
            success: false,
            errors: [
              err instanceof Error
                ? err.message
                : "Enter a valid 10-digit Ghana Mobile Money number.",
            ],
          },
          { status: 422 }
        );
      }
    }

    const providerLabel = (momoProvider || "MTN").trim();
    const amountBigInt = BigInt(amountMinor);

    // Verify Wallet PIN & lockout before processing any withdrawal
    const walletSecurity = await prisma.wallet.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        pinHash: true,
        pinFailedAttempts: true,
        pinLockedUntil: true,
      },
    });

    if (!walletSecurity) {
      return NextResponse.json(
        { success: false, errors: ["Wallet record not found for user."] },
        { status: 404 }
      );
    }

    if (walletSecurity.status !== WalletStatus.ACTIVE) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            "Wallet is suspended or frozen. Withdrawals are restricted.",
          ],
        },
        { status: 403 }
      );
    }

    if (!walletSecurity.pinHash) {
      return NextResponse.json(
        {
          success: false,
          code: "PIN_NOT_SET",
          errors: [
            "Please create a Wallet PIN before withdrawing funds.",
          ],
        },
        { status: 403 }
      );
    }

    if (
      walletSecurity.pinLockedUntil &&
      new Date() < walletSecurity.pinLockedUntil
    ) {
      const minsLeft = Math.ceil(
        (walletSecurity.pinLockedUntil.getTime() - Date.now()) / 60000
      );
      return NextResponse.json(
        {
          success: false,
          errors: [
            `Withdrawals locked due to too many wrong PIN attempts. Try again in ${minsLeft} minute(s).`,
          ],
        },
        { status: 423 }
      );
    }

    const isPinValid = await verifyPassword(pin, walletSecurity.pinHash);
    if (!isPinValid) {
      const nextAttempts = (walletSecurity.pinFailedAttempts || 0) + 1;
      const shouldLock = nextAttempts >= MAX_PIN_ATTEMPTS;
      const lockUntil = shouldLock
        ? new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000)
        : null;

      await prisma.wallet.update({
        where: { id: walletSecurity.id },
        data: {
          pinFailedAttempts: nextAttempts,
          pinLockedUntil: lockUntil,
        },
      });

      await prisma.auditLog.create({
        data: {
          action: shouldLock ? "WALLET_PIN_LOCKED" : "WALLET_PIN_FAILED",
          entity: "Wallet",
          entityId: walletSecurity.id,
          payload: {
            userId,
            attempts: nextAttempts,
            lockedUntil: lockUntil?.toISOString() || null,
          } as Prisma.InputJsonValue,
        },
      });

      const remaining = Math.max(0, MAX_PIN_ATTEMPTS - nextAttempts);
      return NextResponse.json(
        {
          success: false,
          errors: [
            shouldLock
              ? `Too many incorrect Wallet PIN attempts. Withdrawals locked for ${PIN_LOCK_MINUTES} minutes.`
              : `Incorrect Wallet PIN. ${remaining} attempt(s) remaining.`,
          ],
        },
        { status: shouldLock ? 423 : 403 }
      );
    }

    const existingTx = await prisma.financialTransaction.findFirst({
      where: {
        idempotencyKey,
        actorId: userId,
      },
    });

    if (existingTx) {
      const wallet = await prisma.wallet.findUnique({
        where: { userId },
        select: { availableBalanceMinor: true },
      });

      return NextResponse.json(
        {
          success: true,
          message: "Withdrawal request retrieved (idempotent request).",
          transaction: {
            id: existingTx.id,
            reference: existingTx.reference,
            amountMinor: Number(existingTx.amountMinor),
            currency: existingTx.currency,
            status: existingTx.status,
            type: existingTx.type,
          },
          wallet: {
            availableBalanceMinor: wallet
              ? Number(wallet.availableBalanceMinor)
              : 0,
          },
        },
        { status: 200 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({
        where: { userId },
        select: {
          id: true,
          status: true,
          currency: true,
          availableBalanceMinor: true,
        },
      });

      if (!wallet) {
        throw new Error("WALLET_NOT_FOUND");
      }

      if (wallet.status !== WalletStatus.ACTIVE) {
        throw new Error("WALLET_SUSPENDED");
      }

      if (wallet.availableBalanceMinor < amountBigInt) {
        throw new Error("INSUFFICIENT_FUNDS");
      }

      const withdrawReference = `WITHDRAW-${crypto
        .randomBytes(8)
        .toString("hex")
        .toUpperCase()}`;

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          availableBalanceMinor: { decrement: amountBigInt },
          pinFailedAttempts: 0,
          pinLockedUntil: null,
        },
        select: {
          id: true,
          availableBalanceMinor: true,
        },
      });

      const transaction = await tx.financialTransaction.create({
        data: {
          reference: withdrawReference,
          idempotencyKey,
          type: FinancialTransactionType.WITHDRAWAL,
          status: FinancialTransactionStatus.COMPLETED,
          amountMinor: amountBigInt,
          currency: wallet.currency,
          actorId: userId,
          paymentProvider: normalizedPhone ? "MOMO_WITHDRAWAL" : "WALLET",
          metadata: {
            momoPhone: normalizedPhone,
            momoProvider: providerLabel,
            requestedAt: new Date().toISOString(),
          } as Prisma.InputJsonValue,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: transaction.id,
          walletId: wallet.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: amountBigInt,
          currency: wallet.currency,
          description: normalizedPhone
            ? `MoMo withdrawal to ${normalizedPhone} (${providerLabel})`
            : `Wallet withdrawal (${withdrawReference})`,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "WITHDRAWAL_REQUESTED",
          entity: "Wallet",
          entityId: wallet.id,
          payload: {
            amountMinor,
            currency: wallet.currency,
            reference: withdrawReference,
            momoPhone: normalizedPhone,
            momoProvider: providerLabel,
            idempotencyKey,
            transactionId: transaction.id,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        updatedWallet,
        reference: withdrawReference,
        transactionId: transaction.id,
      };
    });

    let finalStatus: FinancialTransactionStatus =
      FinancialTransactionStatus.COMPLETED;
    let statusMessage = `Withdrawal of GH₵ ${(amountMinor / 100).toFixed(
      2
    )} processed successfully.`;

    // Attempt live Paystack MoMo transfer when a MoMo number and secret key exist
    if (normalizedPhone && process.env.PAYSTACK_SECRET_KEY) {
      try {
        const transferRes = await transferPaystackMobileMoney({
          name: normalizedPhone,
          phone: normalizedPhone,
          provider: providerLabel,
          amountMinor,
          reference: result.reference,
          reason: `Gen Z Lotto Wallet Withdrawal (${result.reference})`,
        });

        await prisma.financialTransaction.update({
          where: { id: result.transactionId },
          data: {
            status: FinancialTransactionStatus.COMPLETED,
            paymentProvider: "PAYSTACK_TRANSFER_MOMO",
            providerRef: transferRes.transferCode || result.reference,
            metadata: {
              momoPhone: normalizedPhone,
              momoProvider: providerLabel,
              transferCode: transferRes.transferCode,
              transferStatus: transferRes.status,
            } as Prisma.InputJsonValue,
          },
        });

        statusMessage = `GH₵ ${(amountMinor / 100).toFixed(
          2
        )} sent to ${normalizedPhone} (${providerLabel.toUpperCase()}) via Paystack MoMo!`;
      } catch (transferErr) {
        finalStatus = FinancialTransactionStatus.PENDING;
        const reason =
          transferErr instanceof Error
            ? transferErr.message
            : "Instant Paystack transfer unavailable";

        await prisma.financialTransaction.update({
          where: { id: result.transactionId },
          data: {
            status: FinancialTransactionStatus.PENDING,
            paymentProvider: "MANUAL_MOMO",
            metadata: {
              momoPhone: normalizedPhone,
              momoProvider: providerLabel,
              transferNote: reason,
              awaitingAdminPayout: true,
            } as Prisma.InputJsonValue,
          },
        });

        statusMessage = `Withdrawal of GH₵ ${(amountMinor / 100).toFixed(
          2
        )} to ${normalizedPhone} (${providerLabel.toUpperCase()}) is queued for admin MoMo payout (${result.reference}).`;
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: statusMessage,
        transaction: {
          id: result.transactionId,
          reference: result.reference,
          amountMinor,
          currency: "GHS",
          status: finalStatus,
          type: "WITHDRAWAL",
          momoPhone: normalizedPhone,
          momoProvider: providerLabel,
        },
        wallet: {
          availableBalanceMinor: Number(
            result.updatedWallet.availableBalanceMinor
          ),
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error.message === "WALLET_NOT_FOUND") {
      return NextResponse.json(
        { success: false, errors: ["Wallet record not found for user."] },
        { status: 404 }
      );
    }

    if (error.message === "WALLET_SUSPENDED") {
      return NextResponse.json(
        {
          success: false,
          errors: [
            "Wallet is suspended or frozen. Withdrawals are restricted.",
          ],
        },
        { status: 403 }
      );
    }

    if (error.message === "INSUFFICIENT_FUNDS") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Insufficient wallet balance to complete this withdrawal."],
        },
        { status: 400 }
      );
    }

    console.error("Withdrawal Error:", error);
    return NextResponse.json(
      {
        success: false,
        errors: [
          "An unexpected error occurred during withdrawal processing.",
        ],
      },
      { status: 500 }
    );
  }
}
