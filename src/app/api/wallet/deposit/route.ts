import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  WalletStatus,
} from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db/prisma";
import {
  buildCustomerPaystackEmail,
  getAppCallbackUrl,
  initializePaystackTransaction,
} from "@/lib/payments/paystack";

const DepositInitializeSchema = z.object({
  amountMinor: z
    .number()
    .int({ message: "Amount must be an integer in pesewas." })
    .min(100, { message: "Minimum deposit is GH₵ 1.00 (100 pesewas)." })
    .max(10_000_000, { message: "Maximum single deposit is GH₵ 100,000.00." }),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth();
    if (!auth.authorized) {
      return auth.response;
    }

    const userId = auth.user.id;
    const body = await request.json().catch(() => null);
    const parseResult = DepositInitializeSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          success: false,
          errors: parseResult.error.errors.map(
            (e) => `${e.path.join(".")}: ${e.message}`
          ),
        },
        { status: 422 }
      );
    }

    const { amountMinor, idempotencyKey } = parseResult.data;
    const amountBigInt = BigInt(amountMinor);

    if (idempotencyKey) {
      const existingTx = await prisma.financialTransaction.findFirst({
        where: { idempotencyKey, actorId: userId },
      });

      if (existingTx) {
        const meta = (existingTx.metadata as Record<string, any>) || {};
        if (
          existingTx.status === FinancialTransactionStatus.PENDING &&
          typeof meta.authorizationUrl === "string"
        ) {
          return NextResponse.json(
            {
              success: true,
              reference: existingTx.reference,
              authorizationUrl: meta.authorizationUrl,
              accessCode: meta.accessCode ?? null,
              amountMinor: Number(existingTx.amountMinor),
            },
            { status: 200 }
          );
        }

        if (existingTx.status === FinancialTransactionStatus.COMPLETED) {
          return NextResponse.json(
            {
              success: true,
              alreadyCompleted: true,
              reference: existingTx.reference,
              amountMinor: Number(existingTx.amountMinor),
            },
            { status: 200 }
          );
        }
      }
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phoneNumber: true },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, errors: ["User account not found."] },
        { status: 404 }
      );
    }

    const reference = `PAYSTACK-DEP-${crypto
      .randomBytes(8)
      .toString("hex")
      .toUpperCase()}`;

    const { wallet, transaction } = await prisma.$transaction(async (tx) => {
      const userWallet = await tx.wallet.upsert({
        where: { userId },
        update: {},
        create: {
          userId,
          availableBalanceMinor: 0n,
          heldBalanceMinor: 0n,
          currency: "GHS",
          status: WalletStatus.ACTIVE,
        },
      });

      if (userWallet.status !== WalletStatus.ACTIVE) {
        throw new Error("WALLET_SUSPENDED");
      }

      const finTx = await tx.financialTransaction.create({
        data: {
          actorId: userId,
          type: FinancialTransactionType.DEPOSIT,
          status: FinancialTransactionStatus.PENDING,
          amountMinor: amountBigInt,
          currency: "GHS",
          reference,
          paymentProvider: "PAYSTACK",
          idempotencyKey: idempotencyKey ?? null,
          metadata: {
            walletId: userWallet.id,
            phoneNumber: user.phoneNumber,
          },
        },
      });

      await tx.deposit.create({
        data: {
          userId,
          walletId: userWallet.id,
          transactionId: finTx.id,
          provider: "PAYSTACK",
          amountMinor: amountBigInt,
          status: FinancialTransactionStatus.PENDING,
        },
      });

      return { wallet: userWallet, transaction: finTx };
    });

    const callbackUrl = getAppCallbackUrl(request, "/customer/wallet");
    const customerEmail = buildCustomerPaystackEmail(
      user.phoneNumber,
      user.email
    );

    try {
      const initialized = await initializePaystackTransaction({
        email: customerEmail,
        amountMinor,
        reference,
        callbackUrl,
        metadata: {
          userId,
          walletId: wallet.id,
          phoneNumber: user.phoneNumber,
          source: "wallet_deposit",
        },
      });

      await prisma.financialTransaction.update({
        where: { id: transaction.id },
        data: {
          metadata: {
            walletId: wallet.id,
            phoneNumber: user.phoneNumber,
            authorizationUrl: initialized.authorizationUrl,
            accessCode: initialized.accessCode,
          },
        },
      });

      return NextResponse.json(
        {
          success: true,
          reference: initialized.reference,
          authorizationUrl: initialized.authorizationUrl,
          accessCode: initialized.accessCode,
          amountMinor,
        },
        { status: 201 }
      );
    } catch (paystackError) {
      await prisma.$transaction([
        prisma.financialTransaction.update({
          where: { id: transaction.id },
          data: {
            status: FinancialTransactionStatus.FAILED,
            metadata: {
              walletId: wallet.id,
              error:
                paystackError instanceof Error
                  ? paystackError.message
                  : "PAYSTACK_INIT_FAILED",
            },
          },
        }),
        prisma.deposit.updateMany({
          where: { transactionId: transaction.id },
          data: { status: FinancialTransactionStatus.FAILED },
        }),
      ]);

      console.error("Paystack initialize error:", paystackError);
      return NextResponse.json(
        {
          success: false,
          errors: [
            paystackError instanceof Error
              ? paystackError.message
              : "Unable to initialize Paystack payment.",
          ],
        },
        { status: 502 }
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message === "WALLET_SUSPENDED") {
      return NextResponse.json(
        {
          success: false,
          errors: ["Wallet is suspended or frozen. Deposits are restricted."],
        },
        { status: 403 }
      );
    }

    console.error("Deposit initialization error:", error);
    return NextResponse.json(
      {
        success: false,
        errors: ["Unexpected server error initializing deposit."],
      },
      { status: 500 }
    );
  }
}
