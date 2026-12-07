import { NextResponse } from "next/server";
import { FinancialTransactionStatus } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { verifyPaystackTransaction } from "@/lib/payments/paystack";
import { PaystackDepositService } from "@/services/paystack-deposit.service";

const VerifySchema = z.object({
  reference: z.string().min(4).max(128),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => null);
    const parseResult = VerifySchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        { success: false, errors: ["Invalid payment reference."] },
        { status: 422 }
      );
    }

    const { reference } = parseResult.data;

    const verified = await verifyPaystackTransaction(reference);

    if (verified.status !== "success") {
      if (verified.status === "failed") {
        await prisma.$transaction([
          prisma.financialTransaction.updateMany({
            where: {
              reference,
              actorId: auth.user.id,
              status: FinancialTransactionStatus.PENDING,
            },
            data: { status: FinancialTransactionStatus.FAILED },
          }),
          prisma.deposit.updateMany({
            where: {
              userId: auth.user.id,
              status: FinancialTransactionStatus.PENDING,
              transaction: { reference },
            },
            data: { status: FinancialTransactionStatus.FAILED },
          }),
        ]);
      }

      return NextResponse.json(
        {
          success: false,
          status: verified.status,
          errors: [
            verified.gateway_response ||
              `Payment is currently ${verified.status}.`,
          ],
        },
        { status: 400 }
      );
    }

    const result = await PaystackDepositService.completeDeposit({
      reference: verified.reference,
      amountMinor: BigInt(verified.amount),
      currency: verified.currency || "GHS",
      providerRef: verified.id !== undefined ? String(verified.id) : null,
      channel: verified.channel || "PAYSTACK",
      metadata: (verified.metadata as Record<string, unknown>) || null,
      expectedUserId: auth.user.id,
    });

    return NextResponse.json({
      success: true,
      alreadyProcessed: result.alreadyProcessed,
      reference: result.reference,
      amountMinor: Number(result.amountMinor),
      ticket: result.bookingCode
        ? {
            id: result.ticketId ?? null,
            bookingCode: result.bookingCode,
          }
        : null,
      wallet: {
        availableBalanceMinor: Number(result.availableBalanceMinor),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "FORBIDDEN_TRANSACTION") {
      return NextResponse.json(
        { success: false, errors: ["Forbidden: Transaction does not belong to your account."] },
        { status: 403 }
      );
    }
    if (error instanceof Error && error.message === "AMOUNT_MISMATCH") {
      return NextResponse.json(
        { success: false, errors: ["Payment amount mismatch detected."] },
        { status: 400 }
      );
    }

    console.error("Paystack verification error:", error);
    return NextResponse.json(
      {
        success: false,
        errors: [
          error instanceof Error
            ? error.message
            : "Failed to verify Paystack transaction.",
        ],
      },
      { status: 500 }
    );
  }
}
