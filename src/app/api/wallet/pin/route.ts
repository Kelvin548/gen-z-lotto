import { NextResponse } from "next/server";
import { Prisma, WalletStatus } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { prisma } from "@/lib/db/prisma";

const SetWalletPinSchema = z.object({
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Wallet PIN must be 4 to 6 digits (numbers only)."),
  accountPassword: z
    .string()
    .min(1, "Enter your account password to authorize setting your Wallet PIN."),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const body = await request.json().catch(() => null);
    const parsed = SetWalletPinSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parsed.error.errors.map((e) => e.message),
        },
        { status: 422 }
      );
    }

    const { pin, accountPassword } = parsed.data;
    const userId = auth.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, phoneNumber: true },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, errors: ["User account not found."] },
        { status: 404 }
      );
    }

    const passwordValid = await verifyPassword(
      accountPassword,
      user.passwordHash
    );
    if (!passwordValid) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            "Incorrect account password. Your Wallet PIN was not changed.",
          ],
        },
        { status: 403 }
      );
    }

    const pinHash = await hashPassword(pin);

    const wallet = await prisma.wallet.upsert({
      where: { userId },
      update: {
        pinHash,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
      },
      create: {
        userId,
        availableBalanceMinor: 0n,
        heldBalanceMinor: 0n,
        currency: "GHS",
        status: WalletStatus.ACTIVE,
        pinHash,
        pinFailedAttempts: 0,
      },
      select: { id: true },
    });

    await prisma.auditLog.create({
      data: {
        action: "WALLET_PIN_UPDATED",
        entity: "Wallet",
        entityId: wallet.id,
        payload: {
          userId,
          phoneNumber: user.phoneNumber,
          updatedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({
      success: true,
      hasPin: true,
      message: "Wallet PIN saved securely. Use it whenever you withdraw funds.",
    });
  } catch (error) {
    console.error("Failed to set wallet PIN:", error);
    return NextResponse.json(
      { success: false, errors: ["Failed to save Wallet PIN."] },
      { status: 500 }
    );
  }
}
