import { PLAN_DEFINITIONS } from './plans';

export type PaidPlanId = 'PRO_MENSUAL' | 'PRO_ANUAL';

function getPayPalBaseUrl() {
  return process.env.PAYPAL_ENV === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

export function isPayPalConfigured(): boolean {
  return Boolean(process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim());
}

export function getPayPalSubscriptionPlanId(plan: PaidPlanId): string | null {
  const raw =
    plan === 'PRO_ANUAL'
      ? process.env.PAYPAL_PLAN_ID_ANNUAL
      : process.env.PAYPAL_PLAN_ID_MONTHLY;
  return raw?.trim() || null;
}

export async function getPayPalAccessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('PAYPAL_NOT_CONFIGURED');
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`PAYPAL_AUTH_FAILED_${res.status}`);
  }

  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('PAYPAL_TOKEN_MISSING');
  return data.access_token;
}

/**
 * Creates a PayPal Order (Orders API v2) so barbershops in Costa Rica/LATAM
 * can pay 1 month ($15) or 1 year ($150) using Visa/Mastercard without needing a PayPal account.
 */
export async function createPayPalOrder(params: {
  plan: PaidPlanId;
  negocioId: string;
  businessName: string;
  reference: string;
  returnUrl: string;
  cancelUrl: string;
}) {
  const accessToken = await getPayPalAccessToken();
  const planDef = PLAN_DEFINITIONS[params.plan];
  const amountUsd = (planDef.priceUsdCents / 100).toFixed(2);

  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: params.reference,
          custom_id: JSON.stringify({ negocioId: params.negocioId, plan: params.plan, ref: params.reference }),
          description: `NovaCita ${planDef.nombre} — ${params.businessName} (cubre dueño y colaboradores)`,
          amount: {
            currency_code: 'USD',
            value: amountUsd,
          },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: 'NovaCita',
            locale: 'es-ES',
            landing_page: 'GUEST_CHECKOUT',
            shipping_preference: 'NO_SHIPPING',
            user_action: 'PAY_NOW',
            return_url: params.returnUrl,
            cancel_url: params.cancelUrl,
          },
        },
      },
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`PAYPAL_ORDER_CREATE_FAILED_${res.status}`);
  }

  const data = (await res.json()) as {
    id: string;
    status: string;
    links?: Array<{ rel: string; href: string }>;
  };

  const approveUrl =
    data.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href ?? null;

  return {
    orderId: data.id,
    status: data.status,
    approveUrl,
  };
}

export async function capturePayPalOrder(orderId: string) {
  const accessToken = await getPayPalAccessToken();
  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`PAYPAL_CAPTURE_FAILED_${res.status}`);
  }

  return (await res.json()) as {
    id: string;
    status: string;
    purchase_units?: Array<{
      reference_id?: string;
      payments?: { captures?: Array<{ id: string; status: string; amount?: { value: string; currency_code: string } }> };
    }>;
  };
}

/**
 * Creates a recurring PayPal Subscription when PAYPAL_PLAN_ID_* is configured.
 */
export async function createPayPalSubscription(params: {
  plan: PaidPlanId;
  negocioId: string;
  returnUrl: string;
  cancelUrl: string;
}) {
  const paypalPlanId = getPayPalSubscriptionPlanId(params.plan);
  if (!paypalPlanId) {
    throw new Error('PAYPAL_SUBSCRIPTION_PLAN_NOT_CONFIGURED');
  }

  const accessToken = await getPayPalAccessToken();
  const res = await fetch(`${getPayPalBaseUrl()}/v1/billing/subscriptions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      plan_id: paypalPlanId,
      custom_id: JSON.stringify({ negocioId: params.negocioId, plan: params.plan }),
      application_context: {
        brand_name: 'NovaCita',
        locale: 'es-ES',
        shipping_preference: 'NO_SHIPPING',
        user_action: 'SUBSCRIBE_NOW',
        return_url: params.returnUrl,
        cancel_url: params.cancelUrl,
      },
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`PAYPAL_SUBSCRIPTION_CREATE_FAILED_${res.status}`);
  }

  const data = (await res.json()) as {
    id: string;
    status: string;
    links?: Array<{ rel: string; href: string }>;
  };

  return {
    subscriptionId: data.id,
    status: data.status,
    approveUrl: data.links?.find((l) => l.rel === 'approve')?.href ?? null,
  };
}

/**
 * Verifies incoming PayPal Webhook signatures via PayPal's verification API.
 */
export async function verifyPayPalWebhookSignature(
  headers: Headers,
  rawEventBody: unknown,
): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID?.trim();
  if (!webhookId || !isPayPalConfigured()) return false;

  const transmissionId = headers.get('paypal-transmission-id');
  const transmissionTime = headers.get('paypal-transmission-time');
  const certUrl = headers.get('paypal-cert-url');
  const authAlgo = headers.get('paypal-auth-algo');
  const transmissionSig = headers.get('paypal-transmission-sig');

  if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) {
    return false;
  }

  const accessToken = await getPayPalAccessToken();
  const res = await fetch(`${getPayPalBaseUrl()}/v1/notifications/verify-webhook-signature`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      auth_algo: authAlgo,
      cert_url: certUrl,
      transmission_id: transmissionId,
      transmission_sig: transmissionSig,
      transmission_time: transmissionTime,
      webhook_id: webhookId,
      webhook_event: rawEventBody,
    }),
    cache: 'no-store',
  });

  if (!res.ok) return false;
  const data = (await res.json()) as { verification_status?: string };
  return data.verification_status === 'SUCCESS';
}
