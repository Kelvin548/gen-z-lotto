import { NextResponse } from "next/server";
import { verifyPaystackWebhookSignature } from "@/lib/payments/paystack";
import { PaystackDepositService } from "@/services/paystack-deposit.service";
import { WalletService } from "@/services/wallet.service";

export async function handlePaystackWebhook(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-paystack-signature");

    if (!process.env.PAYSTACK_SECRET_KEY?.trim() || !signature) {
      return NextResponse.json(
        { success: false, message: "Missing secret key or signature header" },
        { status: 401 }
      );
    }

    if (!verifyPaystackWebhookSignature(rawBody, signature)) {
      return NextResponse.json(
        { success: false, message: "Invalid signature" },
        { status: 401 }
      );
    }

    const payload = JSON.parse(rawBody);
    const { event, data } = payload;

    if (event === "charge.success") {
      if (data?.status && data.status !== "success") {
        return NextResponse.json(
          { success: true, message: "Non-success charge status ignored" },
          { status: 200 }
        );
      }

      const { metadata, amount, reference, id: providerRef, channel, currency } =
        data || {};

      if (!reference || amount === undefined || amount === null) {
        return NextResponse.json(
          { success: false, message: "Missing reference or amount in webhook payload" },
          { status: 400 }
        );
      }

      try {
        const result = await PaystackDepositService.completeDeposit({
          reference: String(reference),
          amountMinor: BigInt(amount),
          currency: String(currency || "GHS"),
          providerRef: providerRef !== undefined ? String(providerRef) : null,
          channel: channel || "PAYSTACK",
          metadata: metadata || null,
        });

        return NextResponse.json(
          {
            success: true,
            alreadyProcessed: result.alreadyProcessed,
            message: result.alreadyProcessed
              ? "Deposit already processed"
              : "Deposit processed successfully",
          },
          { status: 200 }
        );
      } catch (err: any) {
        if (err?.message === "MISSING_USER_ID") {
          return NextResponse.json(
            { success: false, message: "Missing userId in transaction metadata" },
            { status: 400 }
          );
        }
        if (
          err?.message?.startsWith("INVALID_CURRENCY") ||
          err?.message === "AMOUNT_MISMATCH"
        ) {
          return NextResponse.json(
            { success: false, message: err.message },
            { status: 400 }
          );
        }
        throw err;
      }
    }

    if (event === "transfer.success") {
      const { reference, amount, recipient, transfer_code } = data || {};
      const userId = recipient?.metadata?.userId;

      if (userId) {
        await WalletService.fulfillWithdrawal(
          userId,
          BigInt(amount),
          reference,
          {
            providerRef: transfer_code || null,
            paymentProvider: "PAYSTACK",
          }
        );
      }

      return NextResponse.json(
        { success: true, message: "Transfer fulfilled successfully" },
        { status: 200 }
      );
    }

    if (event === "transfer.failed" || event === "transfer.reversed") {
      const { reference, amount, recipient } = data || {};
      const userId = recipient?.metadata?.userId;

      if (userId) {
        await WalletService.cancelWithdrawal(
          userId,
          BigInt(amount),
          reference
        );
      }

      return NextResponse.json(
        { success: true, message: "Transfer failure handled and funds restored" },
        { status: 200 }
      );
    }

    return NextResponse.json(
      { success: true, message: "Event ignored" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error processing payment webhook:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}
