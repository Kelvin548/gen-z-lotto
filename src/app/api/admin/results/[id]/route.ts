import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import {
  formatPadTwoDigits,
  formatWinningNumberRow,
} from "@/lib/lottery/results-helper";
import { ResultEvaluationService } from "@/services/result-evaluation.service";

const UpdateResultSchema = z.object({
  drawName: z.string().min(2),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  winningNumbers: z.array(z.union([z.string(), z.number()])).length(5),
  machineNumbers: z.array(z.union([z.string(), z.number()])).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = UpdateResultSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const existing = await prisma.winningNumber.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, errors: ["Published result not found."] },
        { status: 404 }
      );
    }

    const { drawName, date, winningNumbers, machineNumbers = [] } = parsed.data;
    const formattedWinning = formatPadTwoDigits(winningNumbers);
    const updated = await prisma.winningNumber.update({
      where: { id },
      data: {
        numbers: {
          drawName,
          date,
          winningNumbers: formattedWinning,
          machineNumbers: formatPadTwoDigits(machineNumbers, "--"),
          updatedBy: auth.user.phoneNumber,
        } as Prisma.InputJsonValue,
      },
      include: {
        draw: { select: { drawNumber: true, scheduledAt: true } },
      },
    });

    const evaluation = await ResultEvaluationService.evaluateDrawResults({
      drawName,
      date,
      winningNumbers: formattedWinning,
    });

    return NextResponse.json({
      success: true,
      result: formatWinningNumberRow(updated),
      evaluation,
    });
  } catch (error) {
    console.error("Failed to update result:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to update result."] },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;
    const existing = await prisma.winningNumber.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, errors: ["Published result not found."] },
        { status: 404 }
      );
    }

    await prisma.winningNumber.delete({ where: { id } });
    return NextResponse.json({ success: true, deletedId: id });
  } catch (error) {
    console.error("Failed to delete result:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to delete result."] },
      { status: 500 }
    );
  }
}
