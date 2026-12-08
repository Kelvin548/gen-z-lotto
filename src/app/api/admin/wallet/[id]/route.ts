import { NextResponse } from "next/server";
import { FinancialTransactionStatus, Prisma } from "@prisma/client";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;
    const existing = await prisma.financialTransaction.findUnique({
      where: { id },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, errors: ["Transaction not found."] },
        { status: 404 }
      );
    }

    const existingMeta =
      existing.metadata && typeof existing.metadata === "object"
        ? (existing.metadata as Record<string, any>)
        : {};

    const updated = await prisma.financialTransaction.update({
      where: { id },
      data: {
        status: FinancialTransactionStatus.COMPLETED,
        metadata: {
          ...existingMeta,
          awaitingAdminPayout: false,
          paidByAdmin: auth.user.phoneNumber,
          paidAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: "ADMIN_WITHDRAWAL_MARKED_PAID",
        entity: "FinancialTransaction",
        entityId: updated.id,
        payload: {
          reference: updated.reference,
          amountMinor: updated.amountMinor.toString(),
          paidBy: auth.user.phoneNumber,
        } as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({
      success: true,
      id: updated.id,
      status: updated.status,
    });
  } catch (error) {
    console.error("Failed to mark withdrawal paid:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to update transaction status."] },
      { status: 500 }
    );
  }
}
