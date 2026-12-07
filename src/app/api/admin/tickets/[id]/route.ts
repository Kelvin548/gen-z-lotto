import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { parseLineJson } from "@/lib/tickets/format-ticket";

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
    const confirmed = body?.confirmed !== false;

    const ticket = await prisma.ticket.findUnique({
      where: { id },
      include: { lines: true },
    });

    if (!ticket) {
      return NextResponse.json(
        { success: false, errors: ["Ticket not found."] },
        { status: 404 }
      );
    }

    if (ticket.lines.length > 0) {
      const line = ticket.lines[0];
      const existingData = parseLineJson(line.numbers);

      await prisma.ticketLine.update({
        where: { id: line.id },
        data: {
          numbers: {
            ...existingData,
            adminConfirmed: confirmed,
            confirmedAt: confirmed ? new Date().toISOString() : null,
            confirmedBy: auth.user.id,
          } as Prisma.InputJsonValue,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        action: confirmed ? "ADMIN_TICKET_STAKED" : "ADMIN_TICKET_UNSTAKED",
        entity: "Ticket",
        entityId: ticket.id,
        payload: {
          bookingCode: ticket.bookingCode,
          confirmedBy: auth.user.phoneNumber,
        } as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({
      success: true,
      id: ticket.id,
      adminConfirmed: confirmed,
    });
  } catch (error) {
    console.error("Failed to update ticket confirmation:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to update ticket."] },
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

    const existing = await prisma.ticket.findUnique({
      where: { id },
      select: { id: true, bookingCode: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, errors: ["Ticket not found."] },
        { status: 404 }
      );
    }

    await prisma.ticket.delete({ where: { id } });

    return NextResponse.json({
      success: true,
      deletedId: id,
    });
  } catch (error) {
    console.error("Failed to delete ticket:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to delete ticket."] },
      { status: 500 }
    );
  }
}
