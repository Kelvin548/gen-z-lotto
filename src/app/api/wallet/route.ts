import { NextResponse } from "next/server";
import { TicketStatus, WalletStatus } from "@prisma/client";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { formatDbTicket } from "@/lib/tickets/format-ticket";

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const userId = auth.user.id;

    const wallet = await prisma.wallet.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        availableBalanceMinor: 0n,
        heldBalanceMinor: 0n,
        currency: "GHS",
        status: WalletStatus.ACTIVE,
      },
      select: {
        id: true,
        availableBalanceMinor: true,
        heldBalanceMinor: true,
        currency: true,
        status: true,
        pinHash: true,
        pinLockedUntil: true,
      },
    });

    const [recentDeposits, recentTransactions, winningTickets, lostTickets] = await Promise.all([
      prisma.deposit.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          provider: true,
          externalRef: true,
          amountMinor: true,
          status: true,
          createdAt: true,
          transaction: {
            select: {
              reference: true,
            },
          },
        },
      }),
      prisma.financialTransaction.findMany({
        where: { actorId: userId },
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          reference: true,
          type: true,
          status: true,
          amountMinor: true,
          currency: true,
          paymentProvider: true,
          metadata: true,
          createdAt: true,
        },
      }),
      prisma.ticket.findMany({
        where: { userId, status: TicketStatus.WON },
        include: {
          lines: true,
          draw: { select: { drawNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.ticket.findMany({
        where: { userId, status: TicketStatus.LOST },
        include: {
          lines: true,
          draw: { select: { drawNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    const winningNotifications = winningTickets.map((t) => {
      const f = formatDbTicket(t);
      return {
        ticketId: f.id,
        bookingCode: f.bookingCode,
        drawName: f.drawName,
        wonAmountGhs: f.wonAmountGhs,
        payoutTransferred: f.payoutTransferred,
        winnerMessage: f.winnerMessage,
        createdAt: f.createdAt,
      };
    });

    const lossNotifications = lostTickets
      .map((t) => formatDbTicket(t))
      .filter((f) => Boolean(f.winnerMessage))
      .map((f) => ({
        ticketId: f.id,
        bookingCode: f.bookingCode,
        drawName: f.drawName,
        winnerMessage: f.winnerMessage!,
        createdAt: f.createdAt,
      }));

    return NextResponse.json({
      success: true,
      wallet: {
        id: wallet.id,
        availableBalanceMinor: Number(wallet.availableBalanceMinor),
        heldBalanceMinor: Number(wallet.heldBalanceMinor),
        currency: wallet.currency,
        status: wallet.status,
        hasPin: Boolean(wallet.pinHash),
        pinLockedUntil: wallet.pinLockedUntil
          ? wallet.pinLockedUntil.toISOString()
          : null,
      },
      deposits: recentDeposits.map((d) => ({
        id: d.id,
        reference: d.transaction?.reference ?? d.externalRef ?? d.id,
        provider: d.provider,
        amountMinor: Number(d.amountMinor),
        status: d.status,
        createdAt: d.createdAt.toISOString(),
      })),
      transactions: recentTransactions.map((tx) => ({
        id: tx.id,
        reference: tx.reference,
        type: tx.type,
        status: tx.status,
        amountMinor: Number(tx.amountMinor),
        currency: tx.currency,
        paymentProvider: tx.paymentProvider,
        metadata: tx.metadata ?? null,
        createdAt: tx.createdAt.toISOString(),
      })),
      winningNotifications,
      lossNotifications,
    });
  } catch (error) {
    console.error("Error fetching wallet:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load wallet details."] },
      { status: 500 }
    );
  }
}
