import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

const AdminReplySchema = z.object({
  userId: z.string().min(1, "userId is required."),
  message: z
    .string()
    .trim()
    .min(1, "Message cannot be empty.")
    .max(1000, "Message must be 1000 characters or fewer."),
});

export async function GET(request: Request) {
  try {
    const auth = await requireRole(["ADMIN"]);
    if (!auth.authorized) {
      return auth.response;
    }

    const url = new URL(request.url);
    const activeUserId = url.searchParams.get("userId")?.trim() || "";

    if (activeUserId) {
      await prisma.chatMessage.updateMany({
        where: {
          userId: activeUserId,
          senderRole: "CUSTOMER",
          isRead: false,
        },
        data: { isRead: true },
      });
    }

    const allMessages = await prisma.chatMessage.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
    });

    const userIds = Array.from(new Set(allMessages.map((m) => m.userId)));
    const users =
      userIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: userIds } },
            select: {
              id: true,
              phoneNumber: true,
              profile: { select: { fullName: true } },
            },
          })
        : [];

    const userMap = new Map(users.map((u) => [u.id, u]));

    const threadMap = new Map<
      string,
      {
        userId: string;
        phoneNumber: string;
        fullName: string | null;
        lastMessage: string;
        lastSenderRole: string;
        lastMessageAt: string;
        unreadCount: number;
      }
    >();

    for (const msg of allMessages) {
      const existing = threadMap.get(msg.userId);
      const user = userMap.get(msg.userId);
      const isUnreadCustomerMsg =
        msg.senderRole === "CUSTOMER" && !msg.isRead ? 1 : 0;

      if (!existing) {
        threadMap.set(msg.userId, {
          userId: msg.userId,
          phoneNumber: user?.phoneNumber || msg.senderLabel || msg.userId,
          fullName: user?.profile?.fullName || null,
          lastMessage: msg.message,
          lastSenderRole: msg.senderRole,
          lastMessageAt: msg.createdAt.toISOString(),
          unreadCount: isUnreadCustomerMsg,
        });
      } else {
        existing.unreadCount += isUnreadCustomerMsg;
      }
    }

    const threads = Array.from(threadMap.values());

    if (activeUserId && !threadMap.has(activeUserId)) {
      const targetUser = await prisma.user.findUnique({
        where: { id: activeUserId },
        select: {
          id: true,
          phoneNumber: true,
          profile: { select: { fullName: true } },
        },
      });
      if (targetUser) {
        threads.unshift({
          userId: targetUser.id,
          phoneNumber: targetUser.phoneNumber,
          fullName: targetUser.profile?.fullName || null,
          lastMessage: "Start a conversation with this player...",
          lastSenderRole: "ADMIN",
          lastMessageAt: new Date().toISOString(),
          unreadCount: 0,
        });
      }
    }

    const totalUnread = threads.reduce((sum, t) => sum + t.unreadCount, 0);

    const activeMessages = activeUserId
      ? allMessages
          .filter((m) => m.userId === activeUserId)
          .reverse()
          .map((m) => ({
            id: m.id,
            senderRole: m.senderRole,
            senderLabel: m.senderLabel,
            message: m.message,
            isRead: m.isRead,
            createdAt: m.createdAt.toISOString(),
          }))
      : [];

    return NextResponse.json({
      success: true,
      totalUnread,
      threads,
      messages: activeMessages,
    });
  } catch (error) {
    console.error("Failed to load admin chat inbox:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to load live chat inbox."] },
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
    const parsed = AdminReplySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const { userId, message } = parsed.data;

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!targetUser) {
      return NextResponse.json(
        { success: false, errors: ["Customer account not found."] },
        { status: 404 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      await tx.chatMessage.updateMany({
        where: {
          userId,
          senderRole: "CUSTOMER",
          isRead: false,
        },
        data: { isRead: true },
      });

      return await tx.chatMessage.create({
        data: {
          userId,
          senderRole: "ADMIN",
          senderLabel: "Admin Support",
          message,
          isRead: false,
        },
      });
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
    console.error("Failed to send admin reply:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to send reply."] },
      { status: 500 }
    );
  }
}
