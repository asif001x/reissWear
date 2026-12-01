/**
 * Payment gateway providers implemented in this API.
 *
 * EMPTY ON PURPOSE: no gateway is integrated (no SSLCommerz, bKash/Nagad API, Stripe or
 * PayPal). A payment method of kind `gateway` (SSLCommerz) stays in the configuration, but it
 * can only be enabled, offered at checkout or used for an order once its provider is
 * registered here with a real, tested implementation: payment session creation, validation of
 * the provider's callback/IPN against the provider, and an amount check against the order.
 * Never register a provider that simulates payments.
 */
const IMPLEMENTED_PROVIDERS = new Set();

/** True only for a provider with a real implementation (none yet). */
export const isGatewayIntegrated = (provider) =>
  typeof provider === 'string' && IMPLEMENTED_PROVIDERS.has(provider);
