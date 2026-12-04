import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  LedgerEntryDirection,
  Prisma,
  WalletStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export interface CompletePaystackDepositInput {
  reference: string;
  amountMinor: bigint;
  currency: string;
  providerRef?: string | null;
  channel?: string | null;
  metadata?: Record<string, unknown> | null;
  expectedUserId?: string;
}

export interface CompletePaystackDepositResult {
  alreadyProcessed: boolean;
  transactionId: string;
  reference: string;
  amountMinor: bigint;
  availableBalanceMinor: bigint;
}

export class PaystackDepositService {
  /**
   * Atomically and idempotently credits a user's wallet for a verified Paystack deposit.
   * Safe against concurrent callback + webhook deliveries via atomic status-guarded updateMany.
   */
  static async completeDeposit(
    input: CompletePaystackDepositInput
  ): Promise<CompletePaystackDepositResult> {
    const normalizedCurrency = (input.currency || "GHS").toUpperCase();
    if (normalizedCurrency !== "GHS") {
      throw new Error(`INVALID_CURRENCY:${normalizedCurrency}`);
    }
    if (input.amountMinor <= 0n) {
      throw new Error("INVALID_AMOUNT");
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const existingTx = await tx.financialTransaction.findUnique({
          where: { reference: input.reference },
        });

        const resolvedUserId =
          existingTx?.actorId ||
          input.expectedUserId ||
          (typeof input.metadata?.userId === "string"
            ? input.metadata.userId
            : undefined);

        if (!resolvedUserId) {
          throw new Error("MISSING_USER_ID");
        }

        if (
          existingTx?.actorId &&
          input.expectedUserId &&
          existingTx.actorId !== input.expectedUserId
        ) {
          throw new Error("FORBIDDEN_TRANSACTION");
        }

        const wallet = await tx.wallet.upsert({
          where: { userId: resolvedUserId },
          update: {},
          create: {
            userId: resolvedUserId,
            availableBalanceMinor: 0n,
            heldBalanceMinor: 0n,
            currency: "GHS",
            status: WalletStatus.ACTIVE,
          },
        });

        if (wallet.status !== WalletStatus.ACTIVE) {
          throw new Error("WALLET_NOT_ACTIVE");
        }

        if (existingTx) {
          if (existingTx.amountMinor !== input.amountMinor) {
            await tx.financialTransaction.update({
              where: { id: existingTx.id },
              data: {
                status: FinancialTransactionStatus.FAILED,
                metadata: {
                  ...((existingTx.metadata as Record<string, unknown>) || {}),
                  error: "AMOUNT_MISMATCH",
                  expectedMinor: existingTx.amountMinor.toString(),
                  receivedMinor: input.amountMinor.toString(),
                } as Prisma.InputJsonValue,
              },
            });
            await tx.deposit.updateMany({
              where: { transactionId: existingTx.id },
              data: { status: FinancialTransactionStatus.FAILED },
            });
            throw new Error("AMOUNT_MISMATCH");
          }

          if (existingTx.status === FinancialTransactionStatus.COMPLETED) {
            return {
              alreadyProcessed: true,
              transactionId: existingTx.id,
              reference: existingTx.reference,
              amountMinor: existingTx.amountMinor,
              availableBalanceMinor: wallet.availableBalanceMinor,
            };
          }

          // Atomic guard ensures at most one concurrent worker transitions to COMPLETED
          const claimed = await tx.financialTransaction.updateMany({
            where: {
              id: existingTx.id,
              status: { not: FinancialTransactionStatus.COMPLETED },
            },
            data: {
              status: FinancialTransactionStatus.COMPLETED,
              providerRef: input.providerRef ?? existingTx.providerRef,
              paymentProvider: input.channel || "PAYSTACK",
              metadata: (input.metadata ?? existingTx.metadata ?? undefined) as
                | Prisma.InputJsonValue
                | undefined,
            },
          });

          if (claimed.count === 0) {
            return {
              alreadyProcessed: true,
              transactionId: existingTx.id,
              reference: existingTx.reference,
              amountMinor: existingTx.amountMinor,
              availableBalanceMinor: wallet.availableBalanceMinor,
            };
          }

          const updatedWallet = await tx.wallet.update({
            where: { id: wallet.id },
            data: {
              availableBalanceMinor: { increment: input.amountMinor },
            },
          });

          await tx.deposit.updateMany({
            where: { transactionId: existingTx.id },
            data: {
              status: FinancialTransactionStatus.COMPLETED,
              externalRef: input.providerRef ?? undefined,
              provider: input.channel || "PAYSTACK",
            },
          });

          await tx.ledgerEntry.create({
            data: {
              transactionId: existingTx.id,
              walletId: wallet.id,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: input.amountMinor,
              currency: wallet.currency,
              description: `Paystack wallet deposit (${input.reference})`,
            },
          });

          await tx.financialAuditLog.create({
            data: {
              transactionId: existingTx.id,
              actorId: resolvedUserId,
              action: "PAYSTACK_DEPOSIT_COMPLETED",
              target: wallet.id,
              metadata: {
                reference: input.reference,
                providerRef: input.providerRef ?? null,
                channel: input.channel || "PAYSTACK",
                amountMinor: input.amountMinor.toString(),
              },
            },
          });

          return {
            alreadyProcessed: false,
            transactionId: existingTx.id,
            reference: existingTx.reference,
            amountMinor: input.amountMinor,
            availableBalanceMinor: updatedWallet.availableBalanceMinor,
          };
        }

        // Webhook arrived without a pre-created PENDING transaction
        const createdTx = await tx.financialTransaction.create({
          data: {
            reference: input.reference,
            type: FinancialTransactionType.DEPOSIT,
            status: FinancialTransactionStatus.COMPLETED,
            amountMinor: input.amountMinor,
            currency: "GHS",
            actorId: resolvedUserId,
            providerRef: input.providerRef ?? null,
            paymentProvider: input.channel || "PAYSTACK",
            metadata: (input.metadata ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          },
        });

        await tx.deposit.create({
          data: {
            userId: resolvedUserId,
            walletId: wallet.id,
            transactionId: createdTx.id,
            provider: input.channel || "PAYSTACK",
            externalRef: input.providerRef ?? null,
            amountMinor: input.amountMinor,
            status: FinancialTransactionStatus.COMPLETED,
          },
        });

        const updatedWallet = await tx.wallet.update({
          where: { id: wallet.id },
          data: {
            availableBalanceMinor: { increment: input.amountMinor },
          },
        });

        await tx.ledgerEntry.create({
          data: {
            transactionId: createdTx.id,
            walletId: wallet.id,
            direction: LedgerEntryDirection.CREDIT,
            amountMinor: input.amountMinor,
            currency: wallet.currency,
            description: `Paystack wallet deposit (${input.reference})`,
          },
        });

        await tx.financialAuditLog.create({
          data: {
            transactionId: createdTx.id,
            actorId: resolvedUserId,
            action: "PAYSTACK_DEPOSIT_COMPLETED",
            target: wallet.id,
            metadata: {
              reference: input.reference,
              providerRef: input.providerRef ?? null,
              channel: input.channel || "PAYSTACK",
              amountMinor: input.amountMinor.toString(),
            },
          },
        });

        return {
          alreadyProcessed: false,
          transactionId: createdTx.id,
          reference: createdTx.reference,
          amountMinor: input.amountMinor,
          availableBalanceMinor: updatedWallet.availableBalanceMinor,
        };
      });
    } catch (error) {
      // Handle race condition when two concurrent requests insert the same reference simultaneously
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await prisma.financialTransaction.findUnique({
          where: { reference: input.reference },
        });
        if (existing?.actorId) {
          const wallet = await prisma.wallet.findUnique({
            where: { userId: existing.actorId },
          });
          return {
            alreadyProcessed: true,
            transactionId: existing.id,
            reference: existing.reference,
            amountMinor: existing.amountMinor,
            availableBalanceMinor: wallet?.availableBalanceMinor ?? 0n,
          };
        }
      }
      throw error;
    }
  }
}
