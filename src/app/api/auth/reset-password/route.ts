import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { normalizePhoneNumber } from '@/lib/auth/phone';
import { hashPassword } from '@/lib/auth/password';
import { verifyOTP } from '@/lib/auth/otp';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
    const otp = typeof body?.otp === 'string' ? body.otp.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (!phone || !otp || !newPassword) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'New password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePhoneNumber(phone);
    const altPhone1 = phone.startsWith('0') ? '+233' + phone.slice(1) : phone;
    const altPhone2 = phone.startsWith('+233') ? '0' + phone.slice(4) : phone;

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { phoneNumber: phone },
          { phoneNumber: normalizedPhone },
          { phoneNumber: altPhone1 },
          { phoneNumber: altPhone2 },
        ],
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'No account found with this phone number in the database.' },
        { status: 404 }
      );
    }

    const otpCheck = await verifyOTP(user.phoneNumber, otp, 'PASSWORD_RESET');
    if (!otpCheck.success) {
      const errorMsg =
        otpCheck.reason === 'EXPIRED'
          ? 'OTP has expired. Please request a new one.'
          : otpCheck.reason === 'MAX_ATTEMPTS_EXCEEDED'
          ? 'Too many incorrect OTP attempts. Please request a new one.'
          : 'Invalid or expired OTP code. Please request a new one.';
      return NextResponse.json({ error: errorMsg }, { status: 400 });
    }

    const hashedPassword = await hashPassword(newPassword);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hashedPassword,
        failedLoginAttempts: 0,
        lockedUntil: null,
        status: user.status === 'LOCKED' ? 'ACTIVE' : user.status,
      },
    });

    return NextResponse.json(
      { success: true, message: 'Password reset successfully.' },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Password reset database error:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
