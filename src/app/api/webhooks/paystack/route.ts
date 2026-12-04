import { handlePaystackWebhook } from "@/lib/payments/paystack-webhook";

export async function POST(request: Request) {
  return handlePaystackWebhook(request);
}
