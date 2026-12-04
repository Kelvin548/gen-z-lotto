import { NextResponse } from "next/server";
import { WalletStatus } from "@prisma/client";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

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
      },
    });

    const recentDeposits = await prisma.deposit.findMany({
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
    });

    return NextResponse.json({
      success: true,
      wallet: {
        id: wallet.id,
        availableBalanceMinor: Number(wallet.availableBalanceMinor),
        heldBalanceMinor: Number(wallet.heldBalanceMinor),
        currency: wallet.currency,
        status: wallet.status,
      },
      deposits: recentDeposits.map((d) => ({
        id: d.id,
        reference: d.transaction?.reference ?? d.externalRef ?? d.id,
        provider: d.provider,
        amountMinor: Number(d.amountMinor),
        status: d.status,
        createdAt: d.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Error fetching wallet:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load wallet details."] },
      { status: 500 }
    );
  }
}
