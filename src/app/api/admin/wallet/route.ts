import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

export async function GET() {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const transactions = await prisma.financialTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    const actorIds = Array.from(
      new Set(transactions.map((tx) => tx.actorId).filter(Boolean))
    );

    const users =
      actorIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: {
              id: true,
              phoneNumber: true,
              profile: { select: { fullName: true } },
            },
          })
        : [];

    const userMap = new Map(users.map((u) => [u.id, u]));

    const formatted = transactions.map((tx) => {
      const user = userMap.get(tx.actorId);
      return {
        id: tx.id,
        reference: tx.reference,
        type: tx.type,
        status: tx.status,
        amountGhs: Number(tx.amountMinor) / 100,
        currency: tx.currency,
        paymentProvider: tx.paymentProvider,
        userPhone: user?.phoneNumber || tx.actorId || "Unknown",
        userName: user?.profile?.fullName || null,
        metadata: tx.metadata ?? null,
        createdAt: tx.createdAt.toISOString(),
      };
    });

    return NextResponse.json({
      success: true,
      transactions: formatted,
    });
  } catch (error) {
    console.error("Failed to fetch admin wallet ledger:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load wallet ledger."] },
      { status: 500 }
    );
  }
}
