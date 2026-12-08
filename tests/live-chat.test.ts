import { GET as customerChatGet, POST as customerChatPost } from "@/app/api/chat/route";
import { GET as adminChatGet, POST as adminChatPost } from "@/app/api/admin/chat/route";
import { requireAuth, requireRole } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";

jest.mock("@/lib/auth/rbac", () => ({
  requireAuth: jest.fn(),
  requireRole: jest.fn(),
}));

jest.mock("@/lib/db/prisma", () => ({
  prisma: {
    chatMessage: {
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    user: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

describe("Live Chat APIs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("POST /api/chat rejects empty message with 422", async () => {
    (requireAuth as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "u1", phoneNumber: "+233242760138", status: "ACTIVE" },
    });

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ message: "   " }),
    });
    const res = await customerChatPost(req);
    expect(res.status).toBe(422);
  });

  test("POST /api/chat creates customer message and returns 201", async () => {
    (requireAuth as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "u1", phoneNumber: "+233242760138", status: "ACTIVE" },
    });
    (prisma.chatMessage.create as jest.Mock).mockResolvedValue({
      id: "m1",
      userId: "u1",
      senderRole: "CUSTOMER",
      senderLabel: "+233242760138",
      message: "Hello support!",
      isRead: false,
      createdAt: new Date("2026-12-08T16:30:00.000Z"),
    });

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ message: "Hello support!" }),
    });
    const res = await customerChatPost(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.message.senderRole).toBe("CUSTOMER");
  });

  test("GET /api/admin/chat groups customer threads and unread counts", async () => {
    (requireRole as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "admin-1", phoneNumber: "+233544893582", status: "ACTIVE" },
    });
    (prisma.chatMessage.findMany as jest.Mock).mockResolvedValue([
      {
        id: "m2",
        userId: "u1",
        senderRole: "CUSTOMER",
        senderLabel: "+233242760138",
        message: "Checking my ticket",
        isRead: false,
        createdAt: new Date("2026-12-08T16:31:00.000Z"),
      },
      {
        id: "m1",
        userId: "u1",
        senderRole: "CUSTOMER",
        senderLabel: "+233242760138",
        message: "Hi",
        isRead: false,
        createdAt: new Date("2026-12-08T16:30:00.000Z"),
      },
    ]);
    (prisma.user.findMany as jest.Mock).mockResolvedValue([
      {
        id: "u1",
        phoneNumber: "+233242760138",
        profile: { fullName: "Kwame" },
      },
    ]);

    const res = await adminChatGet(new Request("http://localhost/api/admin/chat"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.totalUnread).toBe(2);
    expect(data.threads[0]).toMatchObject({
      userId: "u1",
      phoneNumber: "+233242760138",
      fullName: "Kwame",
      unreadCount: 2,
    });
  });

  test("POST /api/admin/chat sends ADMIN reply", async () => {
    (requireRole as jest.Mock).mockResolvedValue({
      authorized: true,
      user: { id: "admin-1", phoneNumber: "+233544893582", status: "ACTIVE" },
    });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: "u1" });
    (prisma.$transaction as jest.Mock).mockImplementation(async (cb) => {
      const tx = {
        chatMessage: {
          updateMany: jest.fn(),
          create: jest.fn().mockResolvedValue({
            id: "m3",
            userId: "u1",
            senderRole: "ADMIN",
            senderLabel: "Admin Support",
            message: "Your ticket is staked!",
            isRead: false,
            createdAt: new Date("2026-12-08T16:32:00.000Z"),
          }),
        },
      };
      return cb(tx);
    });

    const req = new Request("http://localhost/api/admin/chat", {
      method: "POST",
      body: JSON.stringify({ userId: "u1", message: "Your ticket is staked!" }),
    });
    const res = await adminChatPost(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.message.senderRole).toBe("ADMIN");
  });
});
