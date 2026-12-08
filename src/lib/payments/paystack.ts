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

export type PaystackMoMoProviderCode = "mtn" | "vod" | "atl";

export interface ChargeMobileMoneyInput {
  email: string;
  amountMinor: number;
  reference: string;
  phone: string;
  provider: PaystackMoMoProviderCode;
  metadata?: Record<string, unknown>;
}

export interface PaystackChargeStepResult {
  reference: string;
  status: string;
  displayText: string;
  amount?: number;
  currency?: string;
  id?: number;
  channel?: string;
}

export function normalizeGhanaMomoPhone(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-()]/g, "");
  if (/^0[235][0-9]{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^\+233[235][0-9]{8}$/.test(cleaned)) {
    return `0${cleaned.slice(4)}`;
  }
  if (/^233[235][0-9]{8}$/.test(cleaned)) {
    return `0${cleaned.slice(3)}`;
  }
  throw new Error(
    "INVALID_MOMO_PHONE: Enter a valid 10-digit Ghana Mobile Money number (e.g. 0544893582)."
  );
}

export function mapMomoProviderToPaystack(
  provider: string
): PaystackMoMoProviderCode {
  const normalized = provider.trim().toLowerCase();
  if (normalized === "mtn") return "mtn";
  if (
    normalized === "telecel" ||
    normalized === "vodafone" ||
    normalized === "vod"
  ) {
    return "vod";
  }
  if (
    normalized === "at" ||
    normalized === "airteltigo" ||
    normalized === "atl" ||
    normalized === "tgo"
  ) {
    return "atl";
  }
  throw new Error(`UNSUPPORTED_MOMO_PROVIDER:${provider}`);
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

async function postPaystackChargeStep(
  endpoint: string,
  body: Record<string, unknown>,
  fallbackReference?: string
): Promise<PaystackChargeStepResult> {
  const secretKey = getPaystackSecretKey();

  const response = await fetch(`${PAYSTACK_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.status || !payload?.data) {
    const message =
      payload?.data?.message ||
      payload?.message ||
      `Paystack mobile money request failed (${response.status})`;
    throw new Error(message);
  }

  const d = payload.data;
  return {
    reference: d.reference || fallbackReference || "",
    status: d.status || "pending",
    displayText:
      d.display_text ||
      d.gateway_response ||
      payload.message ||
      "Follow the prompt on your mobile phone to authorize payment.",
    amount: typeof d.amount === "number" ? d.amount : undefined,
    currency: d.currency,
    id: d.id,
    channel: d.channel,
  };
}

export async function chargePaystackMobileMoney(
  input: ChargeMobileMoneyInput
): Promise<PaystackChargeStepResult> {
  return postPaystackChargeStep(
    "/charge",
    {
      email: input.email,
      amount: input.amountMinor,
      currency: "GHS",
      reference: input.reference,
      mobile_money: {
        phone: input.phone,
        provider: input.provider,
      },
      metadata: input.metadata ?? {},
    },
    input.reference
  );
}

export async function submitPaystackChargeOtp(params: {
  reference: string;
  otp: string;
}): Promise<PaystackChargeStepResult> {
  return postPaystackChargeStep(
    "/charge/submit_otp",
    {
      otp: params.otp,
      reference: params.reference,
    },
    params.reference
  );
}

export type PaystackMoMoTransferBankCode = "MTN" | "VOD" | "ATL";

export function mapMomoProviderToTransferBankCode(
  provider: string
): PaystackMoMoTransferBankCode {
  const chargeCode = mapMomoProviderToPaystack(provider);
  if (chargeCode === "vod") return "VOD";
  if (chargeCode === "atl") return "ATL";
  return "MTN";
}

export interface TransferMobileMoneyInput {
  name: string;
  phone: string;
  provider: string;
  amountMinor: number;
  reference: string;
  reason?: string;
}

export interface PaystackTransferResult {
  recipientCode: string;
  transferCode: string;
  reference: string;
  status: string;
}

export async function transferPaystackMobileMoney(
  input: TransferMobileMoneyInput
): Promise<PaystackTransferResult> {
  const secretKey = getPaystackSecretKey();
  const accountNumber = normalizeGhanaMomoPhone(input.phone);
  const bankCode = mapMomoProviderToTransferBankCode(input.provider);

  const recipientRes = await fetch(`${PAYSTACK_BASE_URL}/transferrecipient`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: "mobile_money",
      name: input.name || accountNumber,
      account_number: accountNumber,
      bank_code: bankCode,
      currency: "GHS",
    }),
  });

  const recipientPayload = (await recipientRes.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: { recipient_code?: string };
  } | null;

  if (
    !recipientRes.ok ||
    !recipientPayload?.status ||
    !recipientPayload.data?.recipient_code
  ) {
    throw new Error(
      recipientPayload?.message ||
        `PAYSTACK_RECIPIENT_FAILED: HTTP ${recipientRes.status}`
    );
  }

  const recipientCode = recipientPayload.data.recipient_code;

  const transferRes = await fetch(`${PAYSTACK_BASE_URL}/transfer`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      source: "balance",
      amount: Math.round(input.amountMinor),
      recipient: recipientCode,
      reference: input.reference,
      reason: input.reason || "Gen Z Lotto Winning Payout",
      currency: "GHS",
    }),
  });

  const transferPayload = (await transferRes.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: {
      transfer_code?: string;
      reference?: string;
      status?: string;
    };
  } | null;

  if (!transferRes.ok || !transferPayload?.status || !transferPayload.data) {
    throw new Error(
      transferPayload?.message ||
        `PAYSTACK_TRANSFER_FAILED: HTTP ${transferRes.status}`
    );
  }

  return {
    recipientCode,
    transferCode: transferPayload.data.transfer_code || "",
    reference: transferPayload.data.reference || input.reference,
    status: transferPayload.data.status || "pending",
  };
}
