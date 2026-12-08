import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import { parseLineJson } from "@/lib/tickets/format-ticket";

export async function POST(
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
    const customMessage =
      typeof body?.message === "string" && body.message.trim()
        ? body.message.trim()
        : "";

    const ticket = await prisma.ticket.findUnique({
      where: { id },
      include: {
        lines: true,
        user: {
          select: {
            phoneNumber: true,
            profile: { select: { fullName: true } },
          },
        },
      },
    });

    if (!ticket) {
      return NextResponse.json(
        { success: false, errors: ["Ticket not found."] },
        { status: 404 }
      );
    }

    if (ticket.status !== "WON") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Only winning tickets (WON) can receive winner notifications."],
        },
        { status: 400 }
      );
    }

    const line = ticket.lines[0];
    if (!line) {
      return NextResponse.json(
        { success: false, errors: ["Ticket has no bet lines to update."] },
        { status: 400 }
      );
    }

    const existingData = parseLineJson(line.numbers);
    const wonAmountGhs =
      Number(existingData.wonAmountGhs) ||
      (ticket.potentialPayout ? Number(ticket.potentialPayout) / 100 : 0);
    const drawName =
      typeof existingData.drawName === "string"
        ? existingData.drawName
        : "National 5/90 Draw";
    const matchedNumbers = Array.isArray(existingData.matchedNumbers)
      ? existingData.matchedNumbers.join(", ")
      : "";

    const defaultMessage = `Congratulations! Your ticket ${ticket.bookingCode} (${drawName}) WON GH₵ ${wonAmountGhs.toFixed(2)}${
      matchedNumbers ? ` (Matched: ${matchedNumbers})` : ""
    }. Your winnings are ready for MoMo payout!`;
    const winnerMessage = customMessage || defaultMessage;
    const notifiedAt = new Date().toISOString();

    await prisma.ticketLine.update({
      where: { id: line.id },
      data: {
        numbers: {
          ...existingData,
          winnerNotified: true,
          winnerNotifiedAt: notifiedAt,
          winnerNotifiedBy: auth.user.phoneNumber,
          winnerMessage,
        } as Prisma.InputJsonValue,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: "WINNER_NOTIFIED",
        entity: "Ticket",
        entityId: ticket.id,
        payload: {
          bookingCode: ticket.bookingCode,
          customerPhone: ticket.user.phoneNumber,
          wonAmountGhs,
          winnerMessage,
          notifiedBy: auth.user.phoneNumber,
          notifiedAt,
        } as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({
      success: true,
      id: ticket.id,
      bookingCode: ticket.bookingCode,
      winnerNotified: true,
      winnerNotifiedAt: notifiedAt,
      winnerMessage,
    });
  } catch (error) {
    console.error("Failed to notify winner:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to send winner notification."] },
      { status: 500 }
    );
  }
}
