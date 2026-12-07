import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { formatDbTicket } from "@/lib/tickets/format-ticket";

export async function GET(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const url = new URL(request.url);
    const dateParam = url.searchParams.get("date")?.trim() || "";
    const search = url.searchParams.get("search")?.trim().toLowerCase() || "";

    const where: any = { userId: auth.user.id };

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const start = new Date(`${dateParam}T00:00:00.000Z`);
      const end = new Date(`${dateParam}T23:59:59.999Z`);
      where.createdAt = { gte: start, lte: end };
    }

    const tickets = await prisma.ticket.findMany({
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
      take: 250,
    });

    let formatted = tickets.map(formatDbTicket);

    if (search) {
      formatted = formatted.filter(
        (t) =>
          t.bookingCode.toLowerCase().includes(search) ||
          t.drawName.toLowerCase().includes(search) ||
          t.gameType.toLowerCase().includes(search) ||
          t.numbers.join(",").includes(search)
      );
    }

    return NextResponse.json({
      success: true,
      tickets: formatted,
    });
  } catch (error) {
    console.error("Failed to fetch customer tickets:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load your tickets."] },
      { status: 500 }
    );
  }
}
