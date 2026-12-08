import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { formatWinningNumberRow } from "@/lib/lottery/results-helper";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await prisma.winningNumber.findMany({
      include: {
        draw: {
          select: {
            drawNumber: true,
            scheduledAt: true,
          },
        },
      },
      orderBy: { publishedAt: "desc" },
      take: 200,
    });

    const results = rows.map(formatWinningNumberRow);
    results.sort((a, b) => {
      const dateCompare = b.date.localeCompare(a.date);
      if (dateCompare !== 0) return dateCompare;
      return b.publishedAt.localeCompare(a.publishedAt);
    });

    return NextResponse.json({ success: true, results });
  } catch (error) {
    console.error("Failed to fetch published results:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load draw results."] },
      { status: 500 }
    );
  }
}
