import crypto from "crypto";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

export interface InitializePaystackInput {
  email: string;
  amountMinor: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
  channels?: string[];
}

export interface InitializePaystackResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

export interface PaystackVerifiedData {
  id: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  channel?: string;
  gateway_response?: string;
  metadata?: Record<string, any> | null;
}

export function getPaystackSecretKey(): string {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret) {
    throw new Error("PAYSTACK_SECRET_KEY is not configured.");
  }
  return secret;
}

export function buildCustomerPaystackEmail(
  phoneNumber: string,
  email?: string | null
): string {
  if (email && email.includes("@")) {
    return email.trim();
  }
  const digits = phoneNumber.replace(/[^0-9]/g, "") || "player";
  return `${digits}@players.genzlotto.com`;
}

export function getAppCallbackUrl(
  request: Request,
  path = "/customer/wallet"
): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost || request.headers.get("host");
  if (host) {
    const isLocal =
      host.startsWith("localhost") || host.startsWith("127.0.0.1");
    const proto =
      request.headers.get("x-forwarded-proto") || (isLocal ? "http" : "https");
    return `${proto}://${host}${path}`;
  }

  const configuredUrl = process.env.APP_URL || "http://localhost:3000";
  return `${configuredUrl.replace(/\/$/, "")}${path}`;
}

export function verifyPaystackWebhookSignature(
  rawBody: string,
  signature: string | null
): boolean {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret || !signature) {
    return false;
  }

  const expectedHash = crypto
    .createHmac("sha512", secret)
    .update(rawBody)
    .digest("hex");

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedHash);

  if (signatureBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(signatureBuffer, expectedBuffer);
}

export async function initializePaystackTransaction(
  input: InitializePaystackInput
): Promise<InitializePaystackResult> {
  const secretKey = getPaystackSecretKey();

  const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: input.email,
      amount: input.amountMinor,
      currency: "GHS",
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata ?? {},
      ...(input.channels ? { channels: input.channels } : {}),
    }),
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.status || !payload?.data?.authorization_url) {
    const message =
      payload?.message ||
      `Paystack initialization failed with status ${response.status}`;
    throw new Error(message);
  }

  return {
    authorizationUrl: payload.data.authorization_url,
    accessCode: payload.data.access_code,
    reference: payload.data.reference,
  };
}

export async function verifyPaystackTransaction(
  reference: string
): Promise<PaystackVerifiedData> {
  const secretKey = getPaystackSecretKey();

  const response = await fetch(
    `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
      cache: "no-store",
    }
  );

  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.status || !payload?.data) {
    const message =
      payload?.message ||
      `Paystack verification failed with status ${response.status}`;
    throw new Error(message);
  }

  return payload.data as PaystackVerifiedData;
}
