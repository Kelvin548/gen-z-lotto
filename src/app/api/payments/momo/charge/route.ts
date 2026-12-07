import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  Prisma,
  WalletStatus,
} from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import {
  buildCustomerPaystackEmail,
  chargePaystackMobileMoney,
  mapMomoProviderToPaystack,
  normalizeGhanaMomoPhone,
} from "@/lib/payments/paystack";
import { PaystackDepositService } from "@/services/paystack-deposit.service";

const MomoChargeSchema = z.object({
  phone: z.string().min(9, "Enter a valid Mobile Money number."),
  provider: z.string().min(2, "Select a Mobile Money network."),
  amountMinor: z
    .number()
    .int("Amount must be an integer in pesewas.")
    .min(100, "Minimum Mobile Money payment is GH₵ 1.00.")
    .max(10_000_000, "Maximum single payment is GH₵ 100,000.00."),
  betDetails: z.record(z.unknown()).optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const userId = auth.user.id;
    const body = await request.json().catch(() => null);
    const parseResult = MomoChargeSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parseResult.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    let localPhone: string;
    let paystackProvider: "mtn" | "vod" | "atl";
    try {
      localPhone = normalizeGhanaMomoPhone(parseResult.data.phone);
      paystackProvider = mapMomoProviderToPaystack(parseResult.data.provider);
    } catch (err) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            err instanceof Error ? err.message : "Invalid Mobile Money input.",
          ],
        },
        { status: 422 }
      );
    }

    const { amountMinor, betDetails } = parseResult.data;
    const amountBigInt = BigInt(amountMinor);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phoneNumber: true },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, errors: ["User account not found."] },
        { status: 404 }
      );
    }

    const reference = `PAYSTACK-MOMO-${crypto
      .randomBytes(8)
      .toString("hex")
      .toUpperCase()}`;

    const { wallet, transaction } = await prisma.$transaction(async (tx) => {
      const userWallet = await tx.wallet.upsert({
        where: { userId },
        update: {},
        create: {
          userId,
          availableBalanceMinor: 0n,
          heldBalanceMinor: 0n,
          currency: "GHS",
          status: WalletStatus.ACTIVE,
        },
      });

      if (userWallet.status !== WalletStatus.ACTIVE) {
        throw new Error("WALLET_SUSPENDED");
      }

      const finTx = await tx.financialTransaction.create({
        data: {
          actorId: userId,
          type: FinancialTransactionType.DEPOSIT,
          status: FinancialTransactionStatus.PENDING,
          amountMinor: amountBigInt,
          currency: "GHS",
          reference,
          paymentProvider: `PAYSTACK_${paystackProvider.toUpperCase()}`,
          metadata: {
            walletId: userWallet.id,
            momoPhone: localPhone,
            momoProvider: paystackProvider,
            ...(betDetails ? { betDetails } : {}),
          } as Prisma.InputJsonValue,
        },
      });

      await tx.deposit.create({
        data: {
          userId,
          walletId: userWallet.id,
          transactionId: finTx.id,
          provider: `PAYSTACK_${paystackProvider.toUpperCase()}`,
          amountMinor: amountBigInt,
          status: FinancialTransactionStatus.PENDING,
        },
      });

      return { wallet: userWallet, transaction: finTx };
    });

    const customerEmail = buildCustomerPaystackEmail(
      user.phoneNumber,
      user.email
    );

    try {
      const chargeResult = await chargePaystackMobileMoney({
        email: customerEmail,
        amountMinor,
        reference,
        phone: localPhone,
        provider: paystackProvider,
        metadata: {
          userId,
          walletId: wallet.id,
          momoPhone: localPhone,
          momoProvider: paystackProvider,
          purpose: betDetails ? "PLAY_TICKET" : "WALLET_TOPUP",
          ...(betDetails ? { betDetails } : {}),
        },
      });

      let ticketInfo: { id: string | null; bookingCode: string } | null = null;
      if (chargeResult.status === "success") {
        const depositResult = await PaystackDepositService.completeDeposit({
          reference: chargeResult.reference,
          amountMinor: BigInt(chargeResult.amount ?? amountMinor),
          currency: chargeResult.currency || "GHS",
          providerRef:
            chargeResult.id !== undefined ? String(chargeResult.id) : null,
          channel: chargeResult.channel || "mobile_money",
          metadata: {
            userId,
            momoPhone: localPhone,
            momoProvider: paystackProvider,
            ...(betDetails ? { betDetails } : {}),
          },
          expectedUserId: userId,
        });
        if (depositResult?.bookingCode) {
          ticketInfo = {
            id: depositResult.ticketId ?? null,
            bookingCode: depositResult.bookingCode,
          };
        }
      }

      return NextResponse.json(
        {
          success: true,
          reference: chargeResult.reference,
          status: chargeResult.status,
          displayText: chargeResult.displayText,
          ticket: ticketInfo,
        },
        { status: 200 }
      );
    } catch (paystackError) {
      await prisma.$transaction([
        prisma.financialTransaction.update({
          where: { id: transaction.id },
          data: {
            status: FinancialTransactionStatus.FAILED,
            metadata: {
              walletId: wallet.id,
              momoPhone: localPhone,
              momoProvider: paystackProvider,
              error:
                paystackError instanceof Error
                  ? paystackError.message
                  : "MOMO_CHARGE_FAILED",
            },
          },
        }),
        prisma.deposit.updateMany({
          where: { transactionId: transaction.id },
          data: { status: FinancialTransactionStatus.FAILED },
        }),
      ]);

      return NextResponse.json(
        {
          success: false,
          errors: [
            paystackError instanceof Error
              ? paystackError.message
              : "Failed to initiate Paystack Mobile Money prompt.",
          ],
        },
        { status: 502 }
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message === "WALLET_SUSPENDED") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Wallet is suspended or frozen. Payments are restricted."],
        },
        { status: 403 }
      );
    }

    console.error("MoMo charge error:", error);
    return NextResponse.json(
      {
        success: false,
        errors: ["Unexpected error initiating Mobile Money payment."],
      },
      { status: 500 }
    );
  }
}
