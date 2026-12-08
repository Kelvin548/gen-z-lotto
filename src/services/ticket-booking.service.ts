import crypto from "crypto";
import {
  DrawStatus,
  FinancialTransactionStatus,
  FinancialTransactionType,
  LedgerEntryDirection,
  Prisma,
  TicketStatus,
  WalletStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export interface PaidBetDetails {
  drawName?: string;
  gameType?: string;
  numbers?: Array<number | null>;
  bankerNumber?: number | null;
  lines?: number;
  stakePerLine?: number;
  minWin?: number;
  maxWin?: number;
  closingTime?: string;
  momoPhone?: string;
  momoProvider?: string;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "standard"
  );
}

function getSelectionBounds(gameType: string): {
  minSelection: number;
  maxSelection: number;
  multiplier: number;
} {
  const normalized = gameType.toLowerCase();
  if (normalized.includes("direct 1")) return { minSelection: 1, maxSelection: 1, multiplier: 10 };
  if (normalized.includes("direct 2")) return { minSelection: 2, maxSelection: 2, multiplier: 220 };
  if (normalized.includes("direct 3")) return { minSelection: 3, maxSelection: 3, multiplier: 1800 };
  if (normalized.includes("direct 4")) return { minSelection: 4, maxSelection: 4, multiplier: 4500 };
  if (normalized.includes("direct 5")) return { minSelection: 5, maxSelection: 5, multiplier: 38000 };
  if (normalized.includes("perm 2")) return { minSelection: 2, maxSelection: 25, multiplier: 220 };
  if (normalized.includes("perm 3")) return { minSelection: 3, maxSelection: 10, multiplier: 1800 };
  if (normalized.includes("banker")) return { minSelection: 1, maxSelection: 1, multiplier: 880 };
  return { minSelection: 1, maxSelection: 10, multiplier: 220 };
}

export class TicketBookingService {
  /**
   * Shared transactional helper to upsert Game/GameType/Draw and create Ticket + TicketLine.
   */
  private static async createTicketWithLinesInTx(
    tx: Prisma.TransactionClient,
    params: {
      ticketNumber: string;
      userId: string;
      amountMinor: bigint;
      betDetails: PaidBetDetails;
      momoPhone?: string | null;
      momoProvider?: string | null;
      paymentMethodLabel: string;
    }
  ): Promise<{
    ticketId: string;
    bookingCode: string;
    drawName: string;
    gameTypeName: string;
    cleanNumbers: number[];
  }> {
    const {
      ticketNumber,
      userId,
      amountMinor,
      betDetails,
      momoPhone,
      momoProvider,
      paymentMethodLabel,
    } = params;

    const drawName = betDetails.drawName || "National 5/90 Draw";
    const gameTypeName = betDetails.gameType || "Direct 2";
    const gameTypeSlug = slugify(gameTypeName);
    const bounds = getSelectionBounds(gameTypeName);

    const game = await tx.game.upsert({
      where: { slug: "5-90-lotto" },
      update: {},
      create: {
        slug: "5-90-lotto",
        name: "5/90 National Lotto",
        description: "Ghana 5/90 Digital Lottery",
        isActive: true,
      },
    });

    const gameType = await tx.gameType.upsert({
      where: {
        gameId_slug: {
          gameId: game.id,
          slug: gameTypeSlug,
        },
      },
      update: {},
      create: {
        gameId: game.id,
        name: gameTypeName,
        slug: gameTypeSlug,
        minSelection: bounds.minSelection,
        maxSelection: bounds.maxSelection,
        multiplier: bounds.multiplier,
        isActive: true,
      },
    });

    const todayDate = new Date().toISOString().slice(0, 10);
    const drawNumber = `${todayDate}-${slugify(drawName)}`.slice(0, 120);

    const draw = await tx.draw.upsert({
      where: { drawNumber },
      update: {},
      create: {
        gameId: game.id,
        drawNumber,
        scheduledAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
        status: DrawStatus.OPEN,
      },
    });

    const bookingCode = `BK-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    const cleanNumbers = Array.isArray(betDetails.numbers)
      ? betDetails.numbers
          .map((n) => (typeof n === "number" ? n : Number(n)))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 90)
      : [];

    const parsedMinWin = Number(betDetails.minWin);
    const parsedMaxWin = Number(betDetails.maxWin);
    const parsedLines = Number(betDetails.lines);
    const parsedStakePerLine = Number(betDetails.stakePerLine);
    const parsedBanker =
      betDetails.bankerNumber !== null &&
      betDetails.bankerNumber !== undefined &&
      String(betDetails.bankerNumber).trim() !== ""
        ? Number(betDetails.bankerNumber)
        : null;

    const potentialPayoutMinor =
      !isNaN(parsedMinWin) && parsedMinWin > 0
        ? BigInt(Math.round(parsedMinWin * 100))
        : null;

    const ticket = await tx.ticket.create({
      data: {
        ticketNumber,
        bookingCode,
        userId,
        drawId: draw.id,
        totalStakeMinor: amountMinor,
        potentialPayout: potentialPayoutMinor,
        status: TicketStatus.ACTIVE,
      },
    });

    const lineStakeMinor =
      !isNaN(parsedStakePerLine) && parsedStakePerLine > 0
        ? BigInt(Math.round(parsedStakePerLine * 100))
        : amountMinor;

    await tx.ticketLine.create({
      data: {
        ticketId: ticket.id,
        gameTypeId: gameType.id,
        lineStakeMinor,
        numbers: {
          numbers: cleanNumbers,
          bankerNumber:
            parsedBanker !== null && !isNaN(parsedBanker) ? parsedBanker : null,
          gameType: gameTypeName,
          drawName,
          lines: !isNaN(parsedLines) && parsedLines > 0 ? parsedLines : 1,
          stakePerLine:
            !isNaN(parsedStakePerLine) && parsedStakePerLine > 0
              ? parsedStakePerLine
              : Number(amountMinor) / 100,
          minWin: !isNaN(parsedMinWin) && parsedMinWin > 0 ? parsedMinWin : 0,
          maxWin: !isNaN(parsedMaxWin) && parsedMaxWin > 0 ? parsedMaxWin : 0,
          closingTime: betDetails.closingTime ?? null,
          momoPhone: momoPhone ?? betDetails.momoPhone ?? null,
          momoProvider: momoProvider ?? betDetails.momoProvider ?? null,
          paymentReference: ticketNumber,
          paymentMethod: paymentMethodLabel,
          adminConfirmed: false,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      ticketId: ticket.id,
      bookingCode: ticket.bookingCode,
      drawName,
      gameTypeName,
      cleanNumbers,
    };
  }

  /**
   * Idempotently records a real database Ticket + TicketLine once a Paystack payment
   * containing `betDetails` is verified/completed.
   */
  static async recordPaidTicket(params: {
    paymentReference: string;
    depositTransactionId: string;
    userId: string;
    walletId: string;
    amountMinor: bigint;
    betDetails: PaidBetDetails;
    momoPhone?: string | null;
    momoProvider?: string | null;
  }): Promise<{ ticketId: string; bookingCode: string; alreadyExists: boolean }> {
    const {
      paymentReference,
      depositTransactionId,
      userId,
      walletId,
      amountMinor,
      betDetails,
      momoPhone,
      momoProvider,
    } = params;

    return await prisma.$transaction(async (tx) => {
      const existing = await tx.ticket.findUnique({
        where: { ticketNumber: paymentReference },
        select: { id: true, bookingCode: true },
      });

      if (existing) {
        return {
          ticketId: existing.id,
          bookingCode: existing.bookingCode,
          alreadyExists: true,
        };
      }

      const created = await this.createTicketWithLinesInTx(tx, {
        ticketNumber: paymentReference,
        userId,
        amountMinor,
        betDetails,
        momoPhone,
        momoProvider,
        paymentMethodLabel: "PAYSTACK_MOMO",
      });

      const wallet = await tx.wallet.findUnique({
        where: { id: walletId },
        select: { availableBalanceMinor: true, currency: true },
      });

      if (wallet && wallet.availableBalanceMinor >= amountMinor) {
        await tx.wallet.update({
          where: { id: walletId },
          data: { availableBalanceMinor: { decrement: amountMinor } },
        });

        const stakeTx = await tx.financialTransaction.create({
          data: {
            reference: `STAKE-${paymentReference}`,
            type: FinancialTransactionType.BET_STAKE,
            status: FinancialTransactionStatus.COMPLETED,
            amountMinor,
            currency: wallet.currency,
            actorId: userId,
            ticketId: created.ticketId,
            paymentProvider: "PAYSTACK_MOMO",
            metadata: {
              bookingCode: created.bookingCode,
              drawName: created.drawName,
              gameType: created.gameTypeName,
              numbers: created.cleanNumbers,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.ledgerEntry.create({
          data: {
            transactionId: stakeTx.id,
            walletId,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor,
            currency: wallet.currency,
            description: `Ticket stake (${created.bookingCode})`,
          },
        });
      }

      await tx.financialTransaction.update({
        where: { id: depositTransactionId },
        data: { ticketId: created.ticketId },
      });

      await tx.auditLog.create({
        data: {
          action: "TICKET_PAID_MOMO",
          entity: "Ticket",
          entityId: created.ticketId,
          payload: {
            bookingCode: created.bookingCode,
            userId,
            drawName: created.drawName,
            gameType: created.gameTypeName,
            numbers: created.cleanNumbers,
            amountMinor: amountMinor.toString(),
            paymentReference,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        ticketId: created.ticketId,
        bookingCode: created.bookingCode,
        alreadyExists: false,
      };
    });
  }

  /**
   * Idempotently stakes a bet directly from the user's active Wallet balance.
   */
  static async recordWalletStakeTicket(params: {
    userId: string;
    amountMinor: bigint;
    idempotencyKey: string;
    betDetails: PaidBetDetails;
  }): Promise<{
    ticketId: string;
    bookingCode: string;
    reference: string;
    availableBalanceMinor: number;
    alreadyExists: boolean;
  }> {
    const { userId, amountMinor, idempotencyKey, betDetails } = params;

    return await prisma.$transaction(async (tx) => {
      const existingTx = await tx.financialTransaction.findFirst({
        where: {
          idempotencyKey,
          actorId: userId,
          type: FinancialTransactionType.BET_STAKE,
        },
        select: {
          reference: true,
          ticketId: true,
        },
      });

      if (existingTx?.ticketId) {
        const [existingTicket, currentWallet] = await Promise.all([
          tx.ticket.findUnique({
            where: { id: existingTx.ticketId },
            select: { id: true, bookingCode: true },
          }),
          tx.wallet.findUnique({
            where: { userId },
            select: { availableBalanceMinor: true },
          }),
        ]);

        if (existingTicket) {
          return {
            ticketId: existingTicket.id,
            bookingCode: existingTicket.bookingCode,
            reference: existingTx.reference,
            availableBalanceMinor: Number(
              currentWallet?.availableBalanceMinor ?? 0n
            ),
            alreadyExists: true,
          };
        }
      }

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

      if (wallet.availableBalanceMinor < amountMinor) {
        throw new Error("INSUFFICIENT_FUNDS");
      }

      const stakeReference = `WALLET-STAKE-${crypto
        .randomBytes(8)
        .toString("hex")
        .toUpperCase()}`;

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { availableBalanceMinor: { decrement: amountMinor } },
        select: { availableBalanceMinor: true },
      });

      const created = await this.createTicketWithLinesInTx(tx, {
        ticketNumber: stakeReference,
        userId,
        amountMinor,
        betDetails,
        paymentMethodLabel: "WALLET_BALANCE",
      });

      const stakeTx = await tx.financialTransaction.create({
        data: {
          reference: stakeReference,
          idempotencyKey,
          type: FinancialTransactionType.BET_STAKE,
          status: FinancialTransactionStatus.COMPLETED,
          amountMinor,
          currency: wallet.currency,
          actorId: userId,
          ticketId: created.ticketId,
          paymentProvider: "WALLET_BALANCE",
          metadata: {
            bookingCode: created.bookingCode,
            drawName: created.drawName,
            gameType: created.gameTypeName,
            numbers: created.cleanNumbers,
          } as Prisma.InputJsonValue,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: stakeTx.id,
          walletId: wallet.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor,
          currency: wallet.currency,
          description: `Wallet bet stake (${created.bookingCode})`,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "TICKET_PAID_WALLET",
          entity: "Ticket",
          entityId: created.ticketId,
          payload: {
            bookingCode: created.bookingCode,
            userId,
            drawName: created.drawName,
            gameType: created.gameTypeName,
            numbers: created.cleanNumbers,
            amountMinor: amountMinor.toString(),
            reference: stakeReference,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        ticketId: created.ticketId,
        bookingCode: created.bookingCode,
        reference: stakeReference,
        availableBalanceMinor: Number(updatedWallet.availableBalanceMinor),
        alreadyExists: false,
      };
    });
  }
}
