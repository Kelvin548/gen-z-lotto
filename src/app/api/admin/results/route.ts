import { NextResponse } from "next/server";
import { DrawStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import {
  formatPadTwoDigits,
  formatWinningNumberRow,
  slugifyDrawName,
} from "@/lib/lottery/results-helper";
import { ResultEvaluationService } from "@/services/result-evaluation.service";

const PublishResultSchema = z.object({
  drawName: z.string().min(2, "Draw name is required."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid YYYY-MM-DD date is required."),
  winningNumbers: z
    .array(z.union([z.string(), z.number()]))
    .length(5, "Exactly 5 winning numbers are required."),
  machineNumbers: z.array(z.union([z.string(), z.number()])).optional(),
});

export async function GET() {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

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

    return NextResponse.json({
      success: true,
      results: rows.map(formatWinningNumberRow),
    });
  } catch (error) {
    console.error("Failed to load admin results:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load results."] },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => null);
    const parsed = PublishResultSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const { drawName, date, winningNumbers, machineNumbers = [] } = parsed.data;
    const formattedWinning = formatPadTwoDigits(winningNumbers);
    const formattedMachine = formatPadTwoDigits(machineNumbers, "--");

    if (formattedWinning.some((n) => n === "--")) {
      return NextResponse.json(
        { success: false, errors: ["All 5 winning numbers are required."] },
        { status: 422 }
      );
    }

    const saved = await prisma.$transaction(async (tx) => {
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

      const drawNumber = `${date}-${slugifyDrawName(drawName)}`.slice(0, 120);

      const draw = await tx.draw.upsert({
        where: { drawNumber },
        update: {
          status: DrawStatus.RESULT_PUBLISHED,
        },
        create: {
          gameId: game.id,
          drawNumber,
          scheduledAt: new Date(`${date}T19:30:00.000Z`),
          status: DrawStatus.RESULT_PUBLISHED,
        },
      });

      const numbersPayload = {
        drawName,
        date,
        winningNumbers: formattedWinning,
        machineNumbers: formattedMachine,
        publishedBy: auth.user.phoneNumber,
      } as Prisma.InputJsonValue;

      const winningRecord = await tx.winningNumber.upsert({
        where: { drawId: draw.id },
        update: {
          numbers: numbersPayload,
          publishedAt: new Date(),
        },
        create: {
          drawId: draw.id,
          numbers: numbersPayload,
        },
        include: {
          draw: {
            select: {
              drawNumber: true,
              scheduledAt: true,
            },
          },
        },
      });

      return winningRecord;
    });

    const evaluation = await ResultEvaluationService.evaluateDrawResults({
      drawName,
      date,
      winningNumbers: formattedWinning,
    });

    return NextResponse.json(
      {
        success: true,
        result: formatWinningNumberRow(saved),
        evaluation,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Failed to publish result:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to publish draw result."] },
      { status: 500 }
    );
  }
}
