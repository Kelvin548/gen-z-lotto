import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { submitPaystackChargeOtp } from "@/lib/payments/paystack";
import { PaystackDepositService } from "@/services/paystack-deposit.service";

const SubmitOtpSchema = z.object({
  reference: z.string().min(4).max(128),
  otp: z.string().min(4, "Enter the OTP code sent to your phone.").max(12),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => null);
    const parseResult = SubmitOtpSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parseResult.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const { reference, otp } = parseResult.data;

    const existingTx = await prisma.financialTransaction.findUnique({
      where: { reference },
      select: { actorId: true, amountMinor: true },
    });

    if (!existingTx) {
      return NextResponse.json(
        { success: false, errors: ["Transaction reference not found."] },
        { status: 404 }
      );
    }

    if (existingTx.actorId && existingTx.actorId !== auth.user.id) {
      return NextResponse.json(
        { success: false, errors: ["Forbidden: Transaction does not belong to your account."] },
        { status: 403 }
      );
    }

    const otpResult = await submitPaystackChargeOtp({
      reference,
      otp: otp.trim(),
    });

    let ticketInfo: { id: string | null; bookingCode: string } | null = null;
    if (otpResult.status === "success") {
      const depositResult = await PaystackDepositService.completeDeposit({
        reference: otpResult.reference,
        amountMinor: BigInt(otpResult.amount ?? Number(existingTx.amountMinor)),
        currency: otpResult.currency || "GHS",
        providerRef: otpResult.id !== undefined ? String(otpResult.id) : null,
        channel: otpResult.channel || "mobile_money",
        expectedUserId: auth.user.id,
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
        reference: otpResult.reference,
        status: otpResult.status,
        displayText: otpResult.displayText,
        ticket: ticketInfo,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("MoMo submit OTP error:", error);
    return NextResponse.json(
      {
        success: false,
        errors: [
          error instanceof Error
            ? error.message
            : "Failed to verify OTP with Paystack.",
        ],
      },
      { status: 502 }
    );
  }
}
