import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import {
  formatDbTicket,
  getGhanaDateKey,
} from "@/lib/tickets/format-ticket";

export async function GET(request: Request) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const url = new URL(request.url);
    const dateParam = url.searchParams.get("date")?.trim() || "";
    const range = url.searchParams.get("range")?.trim() || "all";
    const search = url.searchParams.get("search")?.trim().toLowerCase() || "";

    const todayKey = getGhanaDateKey(0);
    const yesterdayKey = getGhanaDateKey(-1);

    const where: any = {};

    const targetDate =
      dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
        ? dateParam
        : range === "today"
        ? todayKey
        : range === "yesterday"
        ? yesterdayKey
        : "";

    if (targetDate) {
      where.createdAt = {
        gte: new Date(`${targetDate}T00:00:00.000Z`),
        lte: new Date(`${targetDate}T23:59:59.999Z`),
      };
    }

    const [tickets, totalUsers, activeDraws] = await Promise.all([
      prisma.ticket.findMany({
        where,
        include: {
          lines: true,
          draw: true,
          user: {
            select: {
              phoneNumber: true,
              profile: { select: { fullName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      prisma.user.count(),
      prisma.draw.count({ where: { status: "OPEN" } }),
    ]);

    let formatted = tickets.map(formatDbTicket);

    if (search) {
      formatted = formatted.filter(
        (t) =>
          t.bookingCode.toLowerCase().includes(search) ||
          t.customerPhone.toLowerCase().includes(search) ||
          (t.momoPhone && t.momoPhone.toLowerCase().includes(search)) ||
          (t.customerName && t.customerName.toLowerCase().includes(search)) ||
          t.drawName.toLowerCase().includes(search) ||
          t.gameType.toLowerCase().includes(search) ||
          t.numbers.join(", ").includes(search)
      );
    }

    const todayStakeMinor = formatted
      .filter((t) => t.dateKey === todayKey)
      .reduce((sum, t) => sum + t.totalStakeMinor, 0);

    const totalStakeMinor = formatted.reduce(
      (sum, t) => sum + t.totalStakeMinor,
      0
    );

    return NextResponse.json({
      success: true,
      todayKey,
      yesterdayKey,
      stats: {
        totalUsers,
        activeDraws,
        totalTickets: formatted.length,
        todayCount: formatted.filter((t) => t.dateKey === todayKey).length,
        yesterdayCount: formatted.filter((t) => t.dateKey === yesterdayKey)
          .length,
        pendingConfirmCount: formatted.filter((t) => !t.adminConfirmed).length,
        wonCount: formatted.filter((t) => t.status === "WON").length,
        unnotifiedWinnersCount: formatted.filter(
          (t) => t.status === "WON" && !t.winnerNotified
        ).length,
        pendingPayoutWinnersCount: formatted.filter(
          (t) => t.status === "WON" && !t.payoutTransferred
        ).length,
        wonTotalGhs: formatted
          .filter((t) => t.status === "WON")
          .reduce((sum, t) => sum + t.wonAmountGhs, 0),
        todayStakeGhs: todayStakeMinor / 100,
        totalStakeGhs: totalStakeMinor / 100,
      },
      tickets: formatted,
    });
  } catch (error) {
    console.error("Failed to fetch admin tickets:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load platform tickets."] },
      { status: 500 }
    );
  }
}
