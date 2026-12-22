import crypto from 'crypto';
import prisma from '../Config/db';

export const DEFAULT_OWN_GATEWAY_PRICE = 99;
export const DEFAULT_MANAGED_GATEWAY_PRICE = 149;

export type GatewayPricing = {
  ownGatewayMonthlyPrice: number;
  managedGatewayMonthlyPrice: number;
};

export type ClearingBusiness = {
  id: number;
  clearingApiKey?: string | null;
  clearingPageCode?: string | null;
  clearingSandbox?: boolean | null;
};

export type ClearingResolution = {
  mode: 'OWN' | 'MANAGED' | 'SANDBOX';
  apiKey: string | null;
  pageCode: string | null;
  sandbox: boolean;
};

export type PaymentLinkInput = {
  invoiceId: number;
  amount: number;
  description: string;
  clientName: string;
  clientPhone?: string | null;
  clientEmail?: string | null;
};

export type PaymentLinkResult = {
  paymentUrl: string;
  paymentStatus: 'PENDING';
  gatewayProcessId: string | null;
  gatewayReference: string | null;
  clearingMode: 'OWN' | 'MANAGED' | 'SANDBOX';
};

const sandboxHost = () =>
  process.env.MESHULAM_SANDBOX_URL || 'https://sandbox.meshulam.co.il/api/light/server/1.0/createPaymentProcess';

const liveHost = () =>
  process.env.MESHULAM_LIVE_URL || 'https://secure.meshulam.co.il/api/light/server/1.0/createPaymentProcess';

export const hasOwnClearing = (business: ClearingBusiness) =>
  Boolean(String(business.clearingApiKey || '').trim() && String(business.clearingPageCode || '').trim());

export async function getGatewayPricing(): Promise<GatewayPricing> {
  let settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  if (!settings) {
    settings = await prisma.systemSettings.create({
      data: { id: 1, supportPhone: '972500000000' },
    });
  }
  return {
    ownGatewayMonthlyPrice: Number(settings.ownGatewayMonthlyPrice ?? DEFAULT_OWN_GATEWAY_PRICE),
    managedGatewayMonthlyPrice: Number(settings.managedGatewayMonthlyPrice ?? DEFAULT_MANAGED_GATEWAY_PRICE),
  };
}

export function tierMonthlyPrice(ownClearing: boolean, pricing: GatewayPricing): number {
  return ownClearing ? pricing.ownGatewayMonthlyPrice : pricing.managedGatewayMonthlyPrice;
}

export function resolveClearing(business: ClearingBusiness): ClearingResolution {
  const apiKey = String(business.clearingApiKey || '').trim();
  const pageCode = String(business.clearingPageCode || '').trim();
  if (apiKey && pageCode) {
    return {
      mode: 'OWN',
      apiKey,
      pageCode,
      sandbox: business.clearingSandbox !== false,
    };
  }

  const envKey = String(process.env.MESHULAM_API_KEY || process.env.GROW_API_KEY || '').trim();
  const envPage = String(process.env.MESHULAM_PAGE_CODE || process.env.GROW_PAGE_CODE || '').trim();
  const envSandbox = String(process.env.MESHULAM_SANDBOX || 'true') !== 'false';
  if (envKey && envPage) {
    return { mode: 'MANAGED', apiKey: envKey, pageCode: envPage, sandbox: envSandbox };
  }

  return { mode: 'SANDBOX', apiKey: null, pageCode: null, sandbox: true };
}

const clientBase = () => String(process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');

const sandboxPayment = (invoiceId: number): PaymentLinkResult => {
  const token = crypto.randomBytes(12).toString('hex');
  return {
    paymentUrl: `${clientBase()}/business-invoices?sandboxInvoice=${invoiceId}&token=${token}`,
    paymentStatus: 'PENDING',
    gatewayProcessId: null,
    gatewayReference: token,
    clearingMode: 'SANDBOX',
  };
};

const readProcess = (payload: any) => {
  const data = payload?.data || payload || {};
  const url = data.url || data.paymentUrl || payload?.url;
  const processId = data.processId || data.process_id || payload?.processId;
  const processToken = data.processToken || data.process_token || payload?.processToken;
  if (!url) return null;
  return { url: String(url), processId: processId ? String(processId) : null, processToken: processToken ? String(processToken) : null };
};

export async function createClearingPaymentLink(
  business: ClearingBusiness,
  input: PaymentLinkInput
): Promise<PaymentLinkResult> {
  const resolution = resolveClearing(business);
  if (resolution.mode === 'SANDBOX' || !resolution.apiKey || !resolution.pageCode) {
    return sandboxPayment(input.invoiceId);
  }

  const successUrl = `${clientBase()}/business-invoices?paidInvoice=${input.invoiceId}`;
  const cancelUrl = `${clientBase()}/business-invoices?cancelInvoice=${input.invoiceId}`;
  const notifyUrl = `${String(process.env.SERVER_URL || process.env.API_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, '')}/api/invoices/gateway-notify`;

  const body = new URLSearchParams();
  body.set('pageCode', resolution.pageCode);
  body.set('userId', resolution.apiKey);
  body.set('sum', input.amount.toFixed(2));
  body.set('description', input.description.slice(0, 180));
  body.set('paymentNum', '1');
  body.set('maxPaymentNum', '1');
  body.set('pageField[fullName]', input.clientName);
  if (input.clientPhone) body.set('pageField[phone]', input.clientPhone);
  if (input.clientEmail) body.set('pageField[email]', input.clientEmail);
  body.set('successUrl', successUrl);
  body.set('cancelUrl', cancelUrl);
  body.set('notifyUrl', notifyUrl);
  body.set('cField1', String(input.invoiceId));

  try {
    const response = await fetch(resolution.sandbox ? sandboxHost() : liveHost(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const payload = await response.json().catch(() => null);
    const process = readProcess(payload);
    const accepted = response.ok && (payload?.status === 1 || payload?.status === '1' || Boolean(process?.url));
    if (!accepted || !process?.url) {
      if (resolution.sandbox) return sandboxPayment(input.invoiceId);
      throw new Error(payload?.err?.message || payload?.message || 'יצירת קישור התשלום נכשלה.');
    }
    return {
      paymentUrl: process.url,
      paymentStatus: 'PENDING',
      gatewayProcessId: process.processId,
      gatewayReference: process.processToken,
      clearingMode: resolution.mode,
    };
  } catch (error) {
    if (resolution.sandbox) return sandboxPayment(input.invoiceId);
    throw error;
  }
}

export async function createPlatformSubscriptionLink(input: {
  paymentId: number;
  amount: number;
  payerName: string;
  payerPhone?: string | null;
  payerEmail?: string | null;
  installments?: number;
}): Promise<PaymentLinkResult & { immediate: boolean }> {
  const installments = Math.min(12, Math.max(1, Math.round(Number(input.installments) || 1)));
  const resolution = resolveClearing({ id: 0 });
  const successUrl = `${clientBase()}/business-checkout?subscriptionPayment=${input.paymentId}`;
  if (resolution.mode === 'SANDBOX' || resolution.sandbox || !resolution.apiKey || !resolution.pageCode) {
    return {
      paymentUrl: successUrl,
      paymentStatus: 'PENDING',
      gatewayProcessId: null,
      gatewayReference: null,
      clearingMode: 'SANDBOX',
      immediate: process.env.NODE_ENV !== 'production',
    };
  }

  const notifyUrl = `${String(process.env.SERVER_URL || process.env.API_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, '')}/api/business/subscription-gateway-notify`;
  const body = new URLSearchParams();
  body.set('pageCode', resolution.pageCode);
  body.set('userId', resolution.apiKey);
  body.set('sum', input.amount.toFixed(2));
  body.set('description', `מנוי SmartQueue #${input.paymentId}`.slice(0, 180));
  body.set('paymentNum', String(installments));
  body.set('maxPaymentNum', String(installments));
  body.set('pageField[fullName]', input.payerName);
  if (input.payerPhone) body.set('pageField[phone]', input.payerPhone);
  if (input.payerEmail) body.set('pageField[email]', input.payerEmail);
  body.set('successUrl', successUrl);
  body.set('cancelUrl', `${clientBase()}/business-checkout?subscriptionPayment=${input.paymentId}&cancel=1`);
  body.set('notifyUrl', notifyUrl);
  body.set('cField1', String(input.paymentId));

  const response = await fetch(liveHost(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const payload = await response.json().catch(() => null);
  const gatewayProcess = readProcess(payload);
  const accepted = response.ok && (payload?.status === 1 || payload?.status === '1' || Boolean(gatewayProcess?.url));
  if (!accepted || !gatewayProcess?.url) {
    throw new Error(payload?.err?.message || payload?.message || 'יצירת קישור התשלום נכשלה.');
  }
  return {
    paymentUrl: gatewayProcess.url,
    paymentStatus: 'PENDING',
    gatewayProcessId: gatewayProcess.processId,
    gatewayReference: gatewayProcess.processToken,
    clearingMode: resolution.mode,
    immediate: false,
  };
}

export async function syncTierPrices(pricing: GatewayPricing): Promise<number> {
  const businesses = await prisma.business.findMany({
    where: { feeSource: { not: 'ADMIN' } },
    select: { id: true, clearingApiKey: true, clearingPageCode: true, monthlyFee: true },
  });

  const ownIds: number[] = [];
  const managedIds: number[] = [];
  for (const business of businesses) {
    const own = hasOwnClearing(business);
    const nextFee = tierMonthlyPrice(own, pricing);
    if (Number(business.monthlyFee) === nextFee) continue;
    if (own) ownIds.push(business.id);
    else managedIds.push(business.id);
  }

  const updates: Array<Promise<{ count: number }>> = [];
  if (ownIds.length > 0) {
    updates.push(
      prisma.business.updateMany({
        where: { id: { in: ownIds } },
        data: { monthlyFee: pricing.ownGatewayMonthlyPrice, feeSource: 'TIER' },
      }),
    );
  }
  if (managedIds.length > 0) {
    updates.push(
      prisma.business.updateMany({
        where: { id: { in: managedIds } },
        data: { monthlyFee: pricing.managedGatewayMonthlyPrice, feeSource: 'TIER' },
      }),
    );
  }

  if (updates.length === 0) return 0;
  const results = await Promise.all(updates);
  return results.reduce((sum, result) => sum + result.count, 0);
}
