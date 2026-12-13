import { NextResponse } from "next/server";
import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  LedgerEntryDirection,
  Prisma,
  WalletStatus,
} from "@prisma/client";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { parseLineJson } from "@/lib/tickets/format-ticket";
import {
  normalizeGhanaMomoPhone,
  transferPaystackMobileMoney,
} from "@/lib/payments/paystack";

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
    const body = await request.json().catch(() => ({}));
    const mode: "wallet" | "manual" | "paystack" =
      body?.mode === "wallet"
        ? "wallet"
        : body?.mode === "manual"
        ? "manual"
        : "paystack";
    const requestedPhone =
      typeof body?.momoPhone === "string" ? body.momoPhone.trim() : "";
    const requestedProvider =
      typeof body?.momoProvider === "string" ? body.momoProvider.trim() : "";

    const ticket = await prisma.ticket.findUnique({
      where: { id },
      include: {
        lines: true,
        user: {
          select: {
            id: true,
            phoneNumber: true,
            profile: { select: { fullName: true } },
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

    if (ticket.status !== "WON") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Only winning tickets (WON) can be paid out."],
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
    if (existingData.payoutTransferred === true) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            `Payout has already been transferred for ${ticket.bookingCode} (${existingData.payoutReference || "already paid"}).`,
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

    if (existingCreditTx) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            `Payout transaction already recorded (${existingCreditTx.reference}).`,
          ],
        },
        { status: 409 }
      );
    }

    const requestedAmountGhs = Number(body?.amountGhs);
    const wonAmountGhs =
      Number.isFinite(requestedAmountGhs) && requestedAmountGhs > 0
        ? Number(requestedAmountGhs.toFixed(2))
        : Number(existingData.wonAmountGhs) ||
          (ticket.potentialPayout ? Number(ticket.potentialPayout) / 100 : 0);

    if (!Number.isFinite(wonAmountGhs) || wonAmountGhs <= 0) {
      return NextResponse.json(
        {
          success: false,
          errors: ["Ticket won amount is invalid or zero."],
        },
        { status: 400 }
      );
    }

    const rawPhone =
      requestedPhone ||
      (typeof existingData.momoPhone === "string" && existingData.momoPhone) ||
      ticket.user.phoneNumber;

    let normalizedPhone = rawPhone;
    if (mode !== "wallet") {
      try {
        normalizedPhone = normalizeGhanaMomoPhone(rawPhone);
      } catch (err) {
        return NextResponse.json(
          {
            success: false,
            errors: [
              err instanceof Error
                ? err.message
                : "Invalid Ghana Mobile Money phone number.",
            ],
          },
          { status: 400 }
        );
      }
    }

    const provider =
      requestedProvider ||
      (typeof existingData.momoProvider === "string" &&
        existingData.momoProvider) ||
      "MTN";

    const amountMinor = BigInt(Math.round(wonAmountGhs * 100));
    const payoutReference = `WIN-${ticket.bookingCode}-${Date.now()}`;
    const drawName =
      typeof existingData.drawName === "string"
        ? existingData.drawName
        : "National 5/90 Draw";

    let transferStatus = mode === "wallet" ? "credited_to_wallet" : "completed";
    let paystackTransferCode = "";

    if (mode === "paystack") {
      try {
        const transferResult = await transferPaystackMobileMoney({
          name: ticket.user.profile?.fullName || normalizedPhone,
          phone: normalizedPhone,
          provider,
          amountMinor: Number(amountMinor),
          reference: payoutReference,
          reason: `Gen Z Lotto Win (${ticket.bookingCode} - ${drawName})`,
        });
        transferStatus = transferResult.status;
        paystackTransferCode = transferResult.transferCode;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Paystack transfer request failed.";
        return NextResponse.json(
          {
            success: false,
            errors: [
              `Paystack MoMo transfer failed: ${msg}. You can top up your Paystack balance, pay directly to their Wallet, or use "Mark Paid (Manual MoMo)".`,
            ],
          },
          { status: 502 }
        );
      }
    }

    const paidAt = new Date().toISOString();
    const winnerMessage =
      mode === "wallet"
        ? `Congratulations! Your winning payout of GH₵ ${wonAmountGhs.toFixed(
            2
          )} for ticket ${ticket.bookingCode} has been credited directly to your Wallet balance. You can stake again or withdraw to Mobile Money!`
        : typeof existingData.winnerMessage === "string" &&
          existingData.winnerMessage
        ? existingData.winnerMessage
        : `Congratulations! Your winning payout of GH₵ ${wonAmountGhs.toFixed(
            2
          )} for ticket ${ticket.bookingCode} has been sent to MoMo ${normalizedPhone} (${provider}).`;

    await prisma.$transaction(
      async (tx) => {
        let targetWalletId: string | null = null;

        if (mode === "wallet") {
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

        const [creditTx] = await Promise.all([
          tx.financialTransaction.create({
            data: {
              reference: payoutReference,
              type: FinancialTransactionType.WINNING_CREDIT,
              status: FinancialTransactionStatus.COMPLETED,
              amountMinor,
              currency: "GHS",
              actorId: ticket.user.id,
              ticketId: ticket.id,
              paymentProvider:
                mode === "wallet"
                  ? "WALLET_WINNING_CREDIT"
                  : mode === "paystack"
                  ? "PAYSTACK_TRANSFER_MOMO"
                  : "MANUAL_MOMO",
              metadata: {
                bookingCode: ticket.bookingCode,
                momoPhone: mode === "wallet" ? null : normalizedPhone,
                momoProvider: mode === "wallet" ? "WALLET" : provider,
                mode,
                transferStatus,
                paystackTransferCode: paystackTransferCode || null,
                paidByAdmin: auth.user.phoneNumber,
              } as Prisma.InputJsonValue,
            },
          }),
          tx.ticketLine.update({
            where: { id: line.id },
            data: {
              numbers: {
                ...existingData,
                wonAmountGhs,
                payoutTransferred: true,
                payoutReference,
                payoutMode: mode,
                payoutStatus: transferStatus,
                payoutPhone: mode === "wallet" ? null : normalizedPhone,
                payoutProvider: mode === "wallet" ? "WALLET" : provider,
                payoutAt: paidAt,
                payoutBy: auth.user.phoneNumber,
                paystackTransferCode: paystackTransferCode || null,
                winnerNotified: true,
                winnerNotifiedAt: existingData.winnerNotifiedAt || paidAt,
                winnerMessage,
              } as Prisma.InputJsonValue,
            },
          }),
          tx.auditLog.create({
            data: {
              action:
                mode === "wallet"
                  ? "WINNER_WALLET_CREDITED"
                  : "WINNER_PAYOUT_TRANSFERRED",
              entity: "Ticket",
              entityId: ticket.id,
              payload: {
                bookingCode: ticket.bookingCode,
                wonAmountGhs,
                momoPhone: mode === "wallet" ? null : normalizedPhone,
                momoProvider: mode === "wallet" ? "WALLET" : provider,
                mode,
                payoutReference,
                paidBy: auth.user.phoneNumber,
              } as Prisma.InputJsonValue,
            },
          }),
        ]);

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
      },
      { maxWait: 10000, timeout: 20000 }
    );

    return NextResponse.json({
      success: true,
      id: ticket.id,
      bookingCode: ticket.bookingCode,
      payoutReference,
      amountGhs: wonAmountGhs,
      momoPhone: mode === "wallet" ? ticket.user.phoneNumber : normalizedPhone,
      momoProvider: mode === "wallet" ? "WALLET" : provider,
      mode,
      transferStatus,
      winnerMessage,
    });
  } catch (error) {
    console.error("Failed to process winner payout:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to process winner MoMo payout."] },
      { status: 500 }
    );
  }
}
