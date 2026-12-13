import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db/prisma';
import { verifyPassword } from '@/lib/auth/password';
import { normalizePhoneNumber } from '@/lib/auth/phone';
import { createSessionCookie } from '@/lib/auth/session';

const LoginSchema = z.object({
  phoneNumber: z.string().optional(),
  phone: z.string().optional(),
  password: z.string().min(1, 'Password is required'),
}).refine((data) => data.phoneNumber || data.phone, {
  message: 'Phone number is required',
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = LoginSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({ error: 'Invalid credentials provided.' }, { status: 400 });
    }

    const rawPhone = (result.data.phoneNumber || result.data.phone || '').trim();
    const normalizedPhone = normalizePhoneNumber(rawPhone);

    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { phoneNumber: normalizedPhone },
          { phoneNumber: rawPhone },
        ],
      },
    });

    const adminUser = await prisma.adminUser.findFirst({
      where: {
        OR: [
          { phoneNumber: normalizedPhone },
          { phoneNumber: rawPhone },
        ],
        isActive: true,
      },
    });

    if (!user && !adminUser) {
      return NextResponse.json({ error: 'Invalid phone number or password.' }, { status: 401 });
    }

    if (user && user.lockedUntil && new Date() < user.lockedUntil) {
      const minutesRemaining = Math.ceil((user.lockedUntil.getTime() - Date.now()) / (60 * 1000));
      return NextResponse.json({
        error: `Account temporarily locked due to failed attempts. Try again in ${minutesRemaining} minutes.`
      }, { status: 423 });
    }

    const userPasswordValid = user
      ? await verifyPassword(result.data.password, user.passwordHash)
      : false;
    const adminPasswordValid = adminUser
      ? await verifyPassword(result.data.password, adminUser.passwordHash)
      : false;

    if (!userPasswordValid && !adminPasswordValid) {
      if (user) {
        const newFailedCount = user.failedLoginAttempts + 1;
        let lockedUntil: Date | null = null;

        if (newFailedCount >= MAX_FAILED_ATTEMPTS) {
          lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
        }

        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: newFailedCount,
            lockedUntil,
            status: lockedUntil ? 'LOCKED' : user.status,
          },
        });
      }

      return NextResponse.json({ error: 'Invalid phone number or password.' }, { status: 401 });
    }

    if (!user && adminUser && adminPasswordValid) {
      const now = new Date();
      user = await prisma.user.create({
        data: {
          phoneNumber: normalizedPhone,
          passwordHash: adminUser.passwordHash,
          isPhoneVerified: true,
          status: 'ACTIVE',
          termsAcceptedAt: now,
          privacyAcceptedAt: now,
        },
      });
    }

    if (!user) {
      return NextResponse.json({ error: 'Invalid phone number or password.' }, { status: 401 });
    }

    if (user.status === 'SUSPENDED' || user.status === 'SELF_EXCLUDED' || user.status === 'DEACTIVATED') {
      return NextResponse.json({ error: `Account access restricted (${user.status}). Contact support.` }, { status: 403 });
    }

    const nextStatus =
      user.status === 'LOCKED' || user.status === 'PENDING_VERIFICATION'
        ? 'ACTIVE'
        : user.status;

    // Reset failed attempts, clear expired lock status, and verify phone on successful login
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        isPhoneVerified: true,
        status: nextStatus,
      },
    });

    const isAdmin = !!adminUser;

    await createSessionCookie({
      userId: user.id,
      phoneNumber: user.phoneNumber,
      role: isAdmin ? 'ADMIN' : 'USER',
      status: nextStatus,
    });

    return NextResponse.json({
      success: true,
      isAdmin,
      message: 'Login successful.',
    });
  } catch (error: any) {
    console.error('Login Error:', error);
    return NextResponse.json({ error: error.message || 'Login failed.' }, { status: 500 });
  }
}
