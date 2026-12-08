import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

export async function GET() {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        phoneNumber: true,
        email: true,
        status: true,
        isPhoneVerified: true,
        lockedUntil: true,
        createdAt: true,
        profile: { select: { fullName: true } },
        wallet: { select: { availableBalanceMinor: true } },
        _count: { select: { tickets: true } },
      },
      take: 1000,
    });

    return NextResponse.json({
      success: true,
      users: users.map((u) => ({
        id: u.id,
        phoneNumber: u.phoneNumber,
        email: u.email,
        name: u.profile?.fullName || u.phoneNumber,
        status: u.status,
        isLocked: Boolean(u.lockedUntil && new Date() < u.lockedUntil),
        walletBalance: Number(u.wallet?.availableBalanceMinor ?? 0) / 100,
        ticketCount: u._count.tickets,
        createdAt: u.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Failed to fetch admin users:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load users."] },
      { status: 500 }
    );
  }
}
