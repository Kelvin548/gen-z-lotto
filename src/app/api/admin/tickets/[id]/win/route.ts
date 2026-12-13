import { NextResponse } from "next/server";
import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  LedgerEntryDirection,
  Prisma,
  TicketStatus,
  WalletStatus,
} from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { parseLineJson } from "@/lib/tickets/format-ticket";

const MarkWinnerSchema = z.object({
  wonAmountGhs: z.number().positive("Win payout amount must be greater than 0.").optional(),
  creditWallet: z.boolean().optional().default(true),
  matchedNumbers: z.array(z.number().int().min(1).max(90)).optional(),
  message: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    const parsed = MarkWinnerSchema.safeParse({
      ...rawBody,
      wonAmountGhs:
        rawBody?.wonAmountGhs !== undefined && rawBody?.wonAmountGhs !== ""
          ? Number(rawBody.wonAmountGhs)
          : undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const { creditWallet, matchedNumbers, message } = parsed.data;

    const ticket = await prisma.ticket.findUnique({
      where: { id },
      include: {
        lines: true,
        user: {
          select: {
            id: true,
            phoneNumber: true,
          },
        },
      },
    });

    if (!ticket) {
      return NextResponse.json(
        { success: false, errors: ["Ticket not found."] },
        { status: 404 }
      );
    }

    if (
      ticket.status === TicketStatus.CANCELLED ||
      ticket.status === TicketStatus.REFUNDED
    ) {
      return NextResponse.json(
        {
          success: false,
          errors: [`Cannot mark a ${ticket.status} ticket as a winner.`],
        },
        { status: 400 }
      );
    }

    const line = ticket.lines[0];
    if (!line) {
      return NextResponse.json(
        { success: false, errors: ["Ticket has no bet lines."] },
        { status: 400 }
      );
    }

    const existingData = parseLineJson(line.numbers);

    const resolvedAmountGhs =
      parsed.data.wonAmountGhs ??
      (Number(existingData.wonAmountGhs) ||
        Number(existingData.minWin) ||
        (ticket.potentialPayout ? Number(ticket.potentialPayout) / 100 : 0));

    if (!Number.isFinite(resolvedAmountGhs) || resolvedAmountGhs <= 0) {
      return NextResponse.json(
        {
          success: false,
          errors: ["Please enter a valid winning payout amount (greater than GH₵ 0.00)."],
        },
        { status: 422 }
      );
    }

    const wonAmountGhs = Number(resolvedAmountGhs.toFixed(2));
    const amountMinor = BigInt(Math.round(wonAmountGhs * 100));

    if (existingData.payoutTransferred === true && creditWallet) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            `Ticket ${ticket.bookingCode} has already been paid out (${existingData.payoutReference || "already credited"}).`,
          ],
        },
        { status: 409 }
      );
    }

    const existingCreditTx = await prisma.financialTransaction.findFirst({
      where: {
        ticketId: ticket.id,
        type: FinancialTransactionType.WINNING_CREDIT,
        status: FinancialTransactionStatus.COMPLETED,
      },
      select: { id: true, reference: true },
    });

    if (existingCreditTx && creditWallet) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            `Payout transaction already recorded for ${ticket.bookingCode} (${existingCreditTx.reference}).`,
          ],
        },
        { status: 409 }
      );
    }

    const drawName =
      typeof existingData.drawName === "string"
        ? existingData.drawName
        : "National 5/90 Draw";
    const gameType =
      typeof existingData.gameType === "string"
        ? existingData.gameType
        : "Standard";

    const nowIso = new Date().toISOString();
    const payoutReference = creditWallet
      ? `WIN-${ticket.bookingCode}-${Date.now()}`
      : (existingData.payoutReference as string | null) || null;

    const defaultMessage = creditWallet
      ? `Congratulations! Your ticket ${ticket.bookingCode} (${drawName}) WON GH₵ ${wonAmountGhs.toFixed(
          2
        )} and has been credited directly to your Wallet balance. You can stake again or withdraw to Mobile Money!`
      : `Congratulations! Your ticket ${ticket.bookingCode} (${drawName}) WON GH₵ ${wonAmountGhs.toFixed(
          2
        )}! Your winning payout is being processed.`;
    const winnerMessage = message || defaultMessage;

    await prisma.$transaction(async (tx) => {
      if (creditWallet) {
        const userWallet = await tx.wallet.upsert({
          where: { userId: ticket.user.id },
          update: {},
          create: {
            userId: ticket.user.id,
            availableBalanceMinor: 0n,
            heldBalanceMinor: 0n,
            currency: "GHS",
            status: WalletStatus.ACTIVE,
          },
          select: { id: true, status: true },
        });

        if (userWallet.status !== WalletStatus.ACTIVE) {
          throw new Error("WALLET_SUSPENDED");
        }

        await tx.wallet.update({
          where: { id: userWallet.id },
          data: {
            availableBalanceMinor: { increment: amountMinor },
          },
        });

        const creditTx = await tx.financialTransaction.create({
          data: {
            reference: payoutReference!,
            type: FinancialTransactionType.WINNING_CREDIT,
            status: FinancialTransactionStatus.COMPLETED,
            amountMinor,
            currency: "GHS",
            actorId: ticket.user.id,
            ticketId: ticket.id,
            paymentProvider: "WALLET_WINNING_CREDIT",
            metadata: {
              bookingCode: ticket.bookingCode,
              drawName,
              gameType,
              mode: "wallet",
              wonAmountGhs,
              paidByAdmin: auth.user.phoneNumber,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.ledgerEntry.create({
          data: {
            transactionId: creditTx.id,
            walletId: userWallet.id,
            direction: LedgerEntryDirection.CREDIT,
            amountMinor,
            currency: "GHS",
            description: `Winning payout credited (${ticket.bookingCode})`,
          },
        });
      }

      await tx.ticket.update({
        where: { id: ticket.id },
        data: { status: TicketStatus.WON },
      });

      await tx.ticketLine.update({
        where: { id: line.id },
        data: {
          numbers: {
            ...existingData,
            wonAmountGhs,
            wonMarkedAt: nowIso,
            wonMarkedBy: auth.user.phoneNumber,
            ...(matchedNumbers ? { matchedNumbers } : {}),
            winnerNotified: true,
            winnerNotifiedAt: nowIso,
            winnerNotifiedBy: auth.user.phoneNumber,
            winnerMessage,
            ...(creditWallet
              ? {
                  payoutTransferred: true,
                  payoutReference,
                  payoutMode: "wallet",
                  payoutStatus: "credited_to_wallet",
                  payoutPhone: null,
                  payoutProvider: "WALLET",
                  payoutAt: nowIso,
                  payoutBy: auth.user.phoneNumber,
                }
              : {}),
          } as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          action: creditWallet
            ? "WINNER_DECLARED_AND_WALLET_CREDITED"
            : "WINNER_DECLARED",
          entity: "Ticket",
          entityId: ticket.id,
          payload: {
            bookingCode: ticket.bookingCode,
            drawName,
            wonAmountGhs,
            creditWallet,
            payoutReference,
            markedBy: auth.user.phoneNumber,
          } as Prisma.InputJsonValue,
        },
      });
    });

    return NextResponse.json({
      success: true,
      id: ticket.id,
      bookingCode: ticket.bookingCode,
      status: TicketStatus.WON,
      wonAmountGhs,
      winnerNotified: true,
      winnerMessage,
      payoutTransferred: creditWallet || Boolean(existingData.payoutTransferred),
      payoutReference,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "WALLET_SUSPENDED") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Player wallet is suspended and cannot receive payout credits."],
        },
        { status: 403 }
      );
    }
    console.error("Failed to mark ticket as winner:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to mark ticket as winner."] },
      { status: 500 }
    );
  }
}
