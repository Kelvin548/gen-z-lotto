import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { formatWinningNumberRow } from "@/lib/lottery/results-helper";
import { ResultEvaluationService } from "@/services/result-evaluation.service";

export async function POST(request: Request) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => ({}));
    const resultId =
      typeof body?.resultId === "string" ? body.resultId.trim() : "";

    if (!resultId) {
      return NextResponse.json(
        { success: false, errors: ["resultId is required."] },
        { status: 400 }
      );
    }

    const row = await prisma.winningNumber.findUnique({
      where: { id: resultId },
      include: {
        draw: { select: { drawNumber: true, scheduledAt: true } },
      },
    });

    if (!row) {
      return NextResponse.json(
        { success: false, errors: ["Published result not found."] },
        { status: 404 }
      );
    }

    const formatted = formatWinningNumberRow(row);
    const evaluation = await ResultEvaluationService.evaluateDrawResults({
      drawName: formatted.drawName,
      date: formatted.date,
      winningNumbers: formatted.winningNumbers,
    });

    return NextResponse.json({
      success: true,
      result: formatted,
      evaluation,
    });
  } catch (error) {
    console.error("Failed to evaluate tickets for result:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to check tickets against result."] },
      { status: 500 }
    );
  }
}
