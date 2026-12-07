import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  LedgerEntryDirection,
  Prisma,
  WalletStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  PaidBetDetails,
  TicketBookingService,
} from "@/services/ticket-booking.service";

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
  ticketId?: string | null;
  bookingCode?: string | null;
}

function extractBetContext(
  txMetadata?: Record<string, unknown> | null,
  inputMetadata?: Record<string, unknown> | null
): {
  betDetails: PaidBetDetails | null;
  momoPhone: string | null;
  momoProvider: string | null;
} {
  const merged = {
    ...(txMetadata || {}),
    ...(inputMetadata || {}),
  } as Record<string, any>;

  const betDetails =
    merged.betDetails && typeof merged.betDetails === "object"
      ? (merged.betDetails as PaidBetDetails)
      : null;

  return {
    betDetails,
    momoPhone: typeof merged.momoPhone === "string" ? merged.momoPhone : null,
    momoProvider:
      typeof merged.momoProvider === "string" ? merged.momoProvider : null,
  };
}

export class PaystackDepositService {
  /**
   * Atomically and idempotently credits a user's wallet for a verified Paystack deposit,
   * and automatically records a database Ticket if `betDetails` metadata is attached.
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

    let depositOutcome: {
      alreadyProcessed: boolean;
      transactionId: string;
      reference: string;
      amountMinor: bigint;
      availableBalanceMinor: bigint;
      userId: string;
      walletId: string;
      txMetadata: Record<string, unknown> | null;
    };

    try {
      depositOutcome = await prisma.$transaction(async (tx) => {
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
          const existingMeta =
            (existingTx.metadata as Record<string, unknown>) || null;

          if (existingTx.amountMinor !== input.amountMinor) {
            await tx.financialTransaction.update({
              where: { id: existingTx.id },
              data: {
                status: FinancialTransactionStatus.FAILED,
                metadata: {
                  ...(existingMeta || {}),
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
              userId: resolvedUserId,
              walletId: wallet.id,
              txMetadata: existingMeta,
            };
          }

          // Merge metadata so betDetails stored on PENDING tx is never overwritten
          const mergedMeta =
            existingMeta || input.metadata
              ? ({
                  ...(existingMeta || {}),
                  ...(input.metadata || {}),
                } as Prisma.InputJsonValue)
              : undefined;

          const claimed = await tx.financialTransaction.updateMany({
            where: {
              id: existingTx.id,
              status: { not: FinancialTransactionStatus.COMPLETED },
            },
            data: {
              status: FinancialTransactionStatus.COMPLETED,
              providerRef: input.providerRef ?? existingTx.providerRef,
              paymentProvider: input.channel || "PAYSTACK",
              metadata: mergedMeta,
            },
          });

          if (claimed.count === 0) {
            return {
              alreadyProcessed: true,
              transactionId: existingTx.id,
              reference: existingTx.reference,
              amountMinor: existingTx.amountMinor,
              availableBalanceMinor: wallet.availableBalanceMinor,
              userId: resolvedUserId,
              walletId: wallet.id,
              txMetadata: existingMeta,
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
            userId: resolvedUserId,
            walletId: wallet.id,
            txMetadata: existingMeta,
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
          userId: resolvedUserId,
          walletId: wallet.id,
          txMetadata: input.metadata || null,
        };
      });
    } catch (error) {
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
          depositOutcome = {
            alreadyProcessed: true,
            transactionId: existing.id,
            reference: existing.reference,
            amountMinor: existing.amountMinor,
            availableBalanceMinor: wallet?.availableBalanceMinor ?? 0n,
            userId: existing.actorId,
            walletId: wallet?.id ?? "",
            txMetadata: (existing.metadata as Record<string, unknown>) || null,
          };
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    }

    const { betDetails, momoPhone, momoProvider } = extractBetContext(
      depositOutcome.txMetadata,
      input.metadata
    );

    let ticketId: string | null = null;
    let bookingCode: string | null = null;

    if (betDetails && depositOutcome.walletId) {
      const ticketResult = await TicketBookingService.recordPaidTicket({
        paymentReference: depositOutcome.reference,
        depositTransactionId: depositOutcome.transactionId,
        userId: depositOutcome.userId,
        walletId: depositOutcome.walletId,
        amountMinor: depositOutcome.amountMinor,
        betDetails,
        momoPhone,
        momoProvider,
      });
      ticketId = ticketResult.ticketId;
      bookingCode = ticketResult.bookingCode;

      const latestWallet = await prisma.wallet.findUnique({
        where: { id: depositOutcome.walletId },
        select: { availableBalanceMinor: true },
      });
      if (latestWallet) {
        depositOutcome.availableBalanceMinor =
          latestWallet.availableBalanceMinor;
      }
    }

    return {
      alreadyProcessed: depositOutcome.alreadyProcessed,
      transactionId: depositOutcome.transactionId,
      reference: depositOutcome.reference,
      amountMinor: depositOutcome.amountMinor,
      availableBalanceMinor: depositOutcome.availableBalanceMinor,
      ticketId,
      bookingCode,
    };
  }
}
