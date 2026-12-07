import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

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
    const body = await request.json().catch(() => ({}));

    if (body?.action === "UNLOCK") {
      const updated = await prisma.user.update({
        where: { id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          status: "ACTIVE",
        },
        select: { id: true, status: true },
      });
      return NextResponse.json({ success: true, user: updated });
    }

    return NextResponse.json(
      { success: false, errors: ["Unsupported action."] },
      { status: 400 }
    );
  } catch (error) {
    console.error("Failed to update user:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to update user."] },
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

    if (id === auth.user.id) {
      return NextResponse.json(
        { success: false, errors: ["You cannot delete your own active admin account."] },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, phoneNumber: true },
    });

    if (!target) {
      return NextResponse.json(
        { success: false, errors: ["User not found."] },
        { status: 404 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.ticket.deleteMany({ where: { userId: id } });
      await tx.withdrawal.deleteMany({ where: { userId: id } });
      await tx.deposit.deleteMany({ where: { userId: id } });
      await tx.financialTransaction.deleteMany({ where: { actorId: id } });
      await tx.user.delete({ where: { id } });
    });

    return NextResponse.json({
      success: true,
      deletedPhone: target.phoneNumber,
    });
  } catch (error) {
    console.error("Failed to delete user:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to delete user."] },
      { status: 500 }
    );
  }
}
