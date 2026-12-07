import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { normalizePhoneNumber } from '@/lib/auth/phone';
import { createAndDeliverOTP } from '@/lib/auth/otp';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';

    if (!phone) {
      return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });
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
      select: { id: true, phoneNumber: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'No account found with this phone number.' },
        { status: 404 }
      );
    }

    const result = await createAndDeliverOTP(
      user.id,
      user.phoneNumber,
      'PASSWORD_RESET'
    );

    return NextResponse.json(
      {
        success: true,
        message: 'OTP generated successfully',
        otp: result.rawOTP,
      },
      { status: 200 }
    );
  } catch (err: any) {
    const message = err?.message || 'Internal server error';
    const status = message.includes('Please wait') ? 429 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
