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
import {
  normalizeGhanaMomoPhone,
  transferPaystackMobileMoney,
} from "@/lib/payments/paystack";

const MarkWinnerSchema = z.object({
  outcome: z.enum(["WON", "LOST"]).optional().default("WON"),
  wonAmountGhs: z.number().positive("Win payout amount must be greater than 0.").optional(),
  creditWallet: z.boolean().optional(),
  payoutMode: z.enum(["wallet", "paystack", "none"]).optional(),
  senderPhone: z.string().trim().optional(),
  senderProvider: z.string().trim().optional(),
  recipientPhone: z.string().trim().optional(),
  recipientProvider: z.string().trim().optional(),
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

    const { outcome, matchedNumbers, message } = parsed.data;
    const payoutMode: "wallet" | "paystack" | "none" =
      parsed.data.payoutMode ??
      (parsed.data.creditWallet === false ? "none" : "wallet");
    const shouldPay = outcome === "WON" && (payoutMode === "wallet" || payoutMode === "paystack");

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

    if (outcome === "LOST") {
      if (existingData.payoutTransferred === true) {
        return NextResponse.json(
          {
            success: false,
            errors: [`Ticket ${ticket.bookingCode} has already been paid out and cannot be marked as lost.`],
          },
          { status: 409 }
        );
      }

      const drawName =
        typeof existingData.drawName === "string"
          ? existingData.drawName
          : "National 5/90 Draw";
      const nowIso = new Date().toISOString();
      const lossMessage =
        message ||
        `Sorry, your ticket ${ticket.bookingCode} (${drawName}) did not win this time. Better luck next time!`;

      await prisma.$transaction(async (tx) => {
        await tx.ticket.update({
          where: { id: ticket.id },
          data: { status: TicketStatus.LOST },
        });

        await tx.ticketLine.update({
          where: { id: line.id },
          data: {
            numbers: {
              ...existingData,
              wonAmountGhs: 0,
              lossMarkedAt: nowIso,
              lossMarkedBy: auth.user.phoneNumber,
              winnerNotified: true,
              winnerNotifiedAt: nowIso,
              winnerNotifiedBy: auth.user.phoneNumber,
              winnerMessage: lossMessage,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.auditLog.create({
          data: {
            action: "TICKET_MARKED_LOST",
            entity: "Ticket",
            entityId: ticket.id,
            payload: {
              bookingCode: ticket.bookingCode,
              drawName,
              lossMessage,
              markedBy: auth.user.phoneNumber,
            } as Prisma.InputJsonValue,
          },
        });
      });

      return NextResponse.json({
        success: true,
        id: ticket.id,
        bookingCode: ticket.bookingCode,
        status: TicketStatus.LOST,
        wonAmountGhs: 0,
        winnerNotified: true,
        winnerMessage: lossMessage,
        payoutTransferred: false,
        payoutReference: null,
      });
    }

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

    if (existingData.payoutTransferred === true && shouldPay) {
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

    if (existingCreditTx && shouldPay) {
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

    const rawSenderPhone =
      parsed.data.senderPhone?.trim() || auth.user.phoneNumber;
    const senderProvider = (parsed.data.senderProvider || "MTN").trim();

    const rawRecipientPhone =
      parsed.data.recipientPhone?.trim() ||
      (typeof existingData.momoPhone === "string" && existingData.momoPhone) ||
      ticket.user.phoneNumber;
    const recipientProvider = (
      parsed.data.recipientProvider ||
      (typeof existingData.momoProvider === "string" && existingData.momoProvider) ||
      "MTN"
    ).trim();

    let normalizedRecipient = rawRecipientPhone;
    if (payoutMode === "paystack") {
      try {
        normalizedRecipient = normalizeGhanaMomoPhone(rawRecipientPhone);
      } catch (err) {
        return NextResponse.json(
          {
            success: false,
            errors: [
              err instanceof Error
                ? err.message
                : "Enter a valid 10-digit winner Ghana Mobile Money number.",
            ],
          },
          { status: 422 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const payoutReference = shouldPay
      ? `WIN-${ticket.bookingCode}-${Date.now()}`
      : (existingData.payoutReference as string | null) || null;

    let transferStatus =
      payoutMode === "wallet"
        ? "credited_to_wallet"
        : payoutMode === "paystack"
        ? "pending"
        : "unpaid";
    let paystackTransferCode = "";

    if (payoutMode === "paystack") {
      try {
        const transferRes = await transferPaystackMobileMoney({
          name: normalizedRecipient,
          phone: normalizedRecipient,
          provider: recipientProvider,
          amountMinor: Number(amountMinor),
          reference: payoutReference!,
          reason: `Gen Z Lotto Win (${ticket.bookingCode} - ${drawName})`,
        });
        transferStatus = transferRes.status;
        paystackTransferCode = transferRes.transferCode;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Paystack transfer request failed.";
        return NextResponse.json(
          {
            success: false,
            errors: [
              `Paystack MoMo transfer failed: ${msg}. Ensure PAYSTACK_SECRET_KEY is live, Transfers are enabled, and your Paystack balance is funded.`,
            ],
          },
          { status: 502 }
        );
      }
    }

    const defaultMessage =
      payoutMode === "paystack"
        ? `Congratulations! Your ticket ${ticket.bookingCode} (${drawName}) WON GH₵ ${wonAmountGhs.toFixed(
            2
          )} and has been sent to MoMo ${normalizedRecipient} (${recipientProvider.toUpperCase()})!`
        : payoutMode === "wallet"
        ? `Congratulations! Your ticket ${ticket.bookingCode} (${drawName}) WON GH₵ ${wonAmountGhs.toFixed(
            2
          )} and has been credited directly to your Wallet balance. You can stake again or withdraw to Mobile Money!`
        : `Congratulations! Your ticket ${ticket.bookingCode} (${drawName}) WON GH₵ ${wonAmountGhs.toFixed(
            2
          )}! Your winning payout is being processed.`;
    const winnerMessage = message || defaultMessage;

    await prisma.$transaction(async (tx) => {
      let targetWalletId: string | null = null;

      if (payoutMode === "wallet") {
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

        targetWalletId = userWallet.id;
      }

      if (shouldPay) {
        const creditTx = await tx.financialTransaction.create({
          data: {
            reference: payoutReference!,
            type: FinancialTransactionType.WINNING_CREDIT,
            status: FinancialTransactionStatus.COMPLETED,
            amountMinor,
            currency: "GHS",
            actorId: ticket.user.id,
            ticketId: ticket.id,
            paymentProvider:
              payoutMode === "paystack"
                ? "PAYSTACK_TRANSFER_MOMO"
                : "WALLET_WINNING_CREDIT",
            providerRef: paystackTransferCode || payoutReference,
            metadata: {
              bookingCode: ticket.bookingCode,
              drawName,
              gameType,
              mode: payoutMode,
              senderPhone: rawSenderPhone,
              senderProvider,
              momoPhone: payoutMode === "paystack" ? normalizedRecipient : null,
              momoProvider:
                payoutMode === "paystack" ? recipientProvider : "WALLET",
              transferStatus,
              paystackTransferCode: paystackTransferCode || null,
              wonAmountGhs,
              paidByAdmin: auth.user.phoneNumber,
            } as Prisma.InputJsonValue,
          },
        });

        if (targetWalletId) {
          await tx.ledgerEntry.create({
            data: {
              transactionId: creditTx.id,
              walletId: targetWalletId,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor,
              currency: "GHS",
              description: `Winning payout credited (${ticket.bookingCode})`,
            },
          });
        }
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
            ...(shouldPay
              ? {
                  payoutTransferred: true,
                  payoutReference,
                  payoutMode,
                  payoutStatus: transferStatus,
                  payoutFromPhone: rawSenderPhone,
                  payoutFromProvider: senderProvider,
                  payoutPhone:
                    payoutMode === "paystack" ? normalizedRecipient : null,
                  payoutProvider:
                    payoutMode === "paystack" ? recipientProvider : "WALLET",
                  paystackTransferCode: paystackTransferCode || null,
                  payoutAt: nowIso,
                  payoutBy: auth.user.phoneNumber,
                }
              : {}),
          } as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          action:
            payoutMode === "paystack"
              ? "WINNER_DECLARED_AND_MOMO_PAID"
              : payoutMode === "wallet"
              ? "WINNER_DECLARED_AND_WALLET_CREDITED"
              : "WINNER_DECLARED",
          entity: "Ticket",
          entityId: ticket.id,
          payload: {
            bookingCode: ticket.bookingCode,
            drawName,
            wonAmountGhs,
            payoutMode,
            senderPhone: rawSenderPhone,
            recipientPhone: normalizedRecipient,
            payoutReference,
            markedBy: auth.user.phoneNumber,
          } as Prisma.InputJsonValue,
        },
      });
    },
    { maxWait: 10000, timeout: 20000 }
    );

    return NextResponse.json({
      success: true,
      id: ticket.id,
      bookingCode: ticket.bookingCode,
      status: TicketStatus.WON,
      wonAmountGhs,
      payoutMode,
      senderPhone: rawSenderPhone,
      recipientPhone: normalizedRecipient,
      recipientProvider,
      winnerNotified: true,
      winnerMessage,
      payoutTransferred: shouldPay || Boolean(existingData.payoutTransferred),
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
