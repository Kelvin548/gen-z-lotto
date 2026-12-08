import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

const SendMessageSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Message cannot be empty.")
    .max(1000, "Message must be 1000 characters or fewer."),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const userId = auth.user.id;
    const url = new URL(request.url);
    const markRead = url.searchParams.get("markRead") === "1";

    if (markRead) {
      await prisma.chatMessage.updateMany({
        where: {
          userId,
          senderRole: "ADMIN",
          isRead: false,
        },
        data: { isRead: true },
      });
    }

    const [messages, unreadCount] = await Promise.all([
      prisma.chatMessage.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
      prisma.chatMessage.count({
        where: {
          userId,
          senderRole: "ADMIN",
          isRead: false,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      unreadCount,
      messages: messages.map((m) => ({
        id: m.id,
        senderRole: m.senderRole,
        senderLabel: m.senderLabel,
        message: m.message,
        isRead: m.isRead,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Failed to fetch customer chat:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load chat messages."] },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => null);
    const parsed = SendMessageSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const created = await prisma.chatMessage.create({
      data: {
        userId: auth.user.id,
        senderRole: "CUSTOMER",
        senderLabel: auth.user.phoneNumber,
        message: parsed.data.message,
        isRead: false,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: {
          id: created.id,
          senderRole: created.senderRole,
          senderLabel: created.senderLabel,
          message: created.message,
          isRead: created.isRead,
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Failed to send customer chat message:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to send message."] },
      { status: 500 }
    );
  }
}
