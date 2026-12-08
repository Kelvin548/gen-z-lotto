import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { TicketBookingService } from "@/services/ticket-booking.service";

const WalletStakeSchema = z.object({
  drawName: z.string().min(2, "Draw name is required."),
  gameType: z.string().min(2, "Game type is required."),
  numbers: z
    .array(z.union([z.number(), z.string()]))
    .min(1, "Select at least 1 number."),
  bankerNumber: z.union([z.number(), z.string()]).nullable().optional(),
  lines: z.number().int().min(1),
  stakePerLine: z.number().positive(),
  finalPayableGhs: z.number().min(0.5, "Minimum stake is GH₵ 0.50."),
  minWin: z.number().nonnegative().optional(),
  maxWin: z.number().nonnegative().optional(),
  closingTime: z.string().optional(),
  idempotencyKey: z.string().min(8).max(128),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => null);
    const parsed = WalletStakeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const data = parsed.data;
    const amountMinor = BigInt(Math.round(data.finalPayableGhs * 100));

    if (amountMinor <= 0n) {
      return NextResponse.json(
        { success: false, errors: ["Stake amount must be greater than zero."] },
        { status: 422 }
      );
    }

    const cleanNumbers = data.numbers
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 90);

    if (cleanNumbers.length === 0) {
      return NextResponse.json(
        { success: false, errors: ["Selected numbers must be between 1 and 90."] },
        { status: 422 }
      );
    }

    const result = await TicketBookingService.recordWalletStakeTicket({
      userId: auth.user.id,
      amountMinor,
      idempotencyKey: data.idempotencyKey,
      betDetails: {
        drawName: data.drawName,
        gameType: data.gameType,
        numbers: cleanNumbers,
        bankerNumber:
          data.bankerNumber !== null && data.bankerNumber !== undefined
            ? Number(data.bankerNumber)
            : null,
        lines: data.lines,
        stakePerLine: data.stakePerLine,
        minWin: data.minWin ?? 0,
        maxWin: data.maxWin ?? 0,
        closingTime: data.closingTime,
      },
    });

    return NextResponse.json(
      {
        success: true,
        ticketId: result.ticketId,
        bookingCode: result.bookingCode,
        reference: result.reference,
        availableBalanceMinor: result.availableBalanceMinor,
        alreadyExists: result.alreadyExists,
      },
      { status: result.alreadyExists ? 200 : 201 }
    );
  } catch (error: any) {
    if (error?.message === "WALLET_NOT_FOUND") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Wallet not found. Please deposit funds into your wallet first."],
        },
        { status: 404 }
      );
    }

    if (error?.message === "WALLET_SUSPENDED") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Your wallet is currently suspended. Contact support."],
        },
        { status: 403 }
      );
    }

    if (error?.message === "INSUFFICIENT_FUNDS") {
      return NextResponse.json(
        {
          success: false,
          errors: [
            "Insufficient wallet balance. Please upload/deposit funds to your wallet first.",
          ],
        },
        { status: 400 }
      );
    }

    console.error("Wallet stake error:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to place bet from wallet."] },
      { status: 500 }
    );
  }
}
