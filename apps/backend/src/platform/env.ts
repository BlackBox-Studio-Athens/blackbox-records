import type { OpenAPIHono } from '@hono/zod-openapi';
import type { FlagshipBinding } from '@cloudflare/flagship/server';
import type { RequestIdVariables } from 'hono/request-id';
import { z } from 'zod';

export const productEnvironmentSchema = z.enum(['LOCAL', 'UAT', 'PRD']);
const workerRuntimeTargetSchema = z.enum(['local', 'uat', 'prd']);
const emailDeliveryPolicySchema = z.enum(['direct', 'uat-sink']);
const absoluteHttpsUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((value) => new URL(value).protocol === 'https:', {
    message: 'Use an absolute HTTPS URL.',
  });

export type ProductEnvironment = z.infer<typeof productEnvironmentSchema>;
export type WorkerRuntimeTarget = z.infer<typeof workerRuntimeTargetSchema>;

export type OperatorIdentity = {
  email: string;
};

export const productEnvironmentProfileSchema = z.object({
  publicSite: z.object({
    origin: z.url(),
    basePath: z.string(),
    pagesProject: z.string().nullable(),
  }),
  publicBackendOrigin: z.url(),
  catalogVerificationPolicy: z.object({
    applyScheduledChanges: z.boolean(),
  }),
  emailDeliveryPolicy: emailDeliveryPolicySchema,
  emailBrand: z.object({
    homeUrl: absoluteHttpsUrlSchema,
    logoUrl: absoluteHttpsUrlSchema,
  }),
  emailProviderTag: workerRuntimeTargetSchema,
  nativeCheckoutEnabledByDefault: z.boolean(),
  productEnvironment: productEnvironmentSchema,
  stripeMode: workerRuntimeTargetSchema,
  requiresDeployedSecretsByDefault: z.boolean(),
  workerDeploymentTarget: workerRuntimeTargetSchema,
});

export type ProductEnvironmentProfile = z.infer<typeof productEnvironmentProfileSchema>;

const productEnvironmentProfileMapSchema = z.record(productEnvironmentSchema, productEnvironmentProfileSchema);

export const productEnvironmentProfiles = productEnvironmentProfileMapSchema.parse({
  LOCAL: {
    publicSite: { origin: 'http://127.0.0.1:4321', basePath: '/blackbox-records/', pagesProject: null },
    publicBackendOrigin: 'http://127.0.0.1:8787',
    catalogVerificationPolicy: {
      applyScheduledChanges: true,
    },
    emailDeliveryPolicy: 'direct',
    emailBrand: {
      homeUrl: 'https://blackbox-records-web-uat.pages.dev/',
      logoUrl: 'https://blackbox-records-web-uat.pages.dev/assets/images/brand/logo-horizontal.png',
    },
    emailProviderTag: 'local',
    nativeCheckoutEnabledByDefault: true,
    productEnvironment: 'LOCAL',
    stripeMode: 'local',
    requiresDeployedSecretsByDefault: false,
    workerDeploymentTarget: 'local',
  },
  UAT: {
    publicSite: {
      origin: 'https://blackbox-records-web-uat.pages.dev',
      basePath: '/',
      pagesProject: 'blackbox-records-web-uat',
    },
    publicBackendOrigin: 'https://blackbox-records-backend-uat.blackboxrecordsathens.workers.dev',
    catalogVerificationPolicy: {
      applyScheduledChanges: false,
    },
    emailDeliveryPolicy: 'uat-sink',
    emailBrand: {
      homeUrl: 'https://blackbox-records-web-uat.pages.dev/',
      logoUrl: 'https://blackbox-records-web-uat.pages.dev/assets/images/brand/logo-horizontal.png',
    },
    emailProviderTag: 'uat',
    nativeCheckoutEnabledByDefault: false,
    productEnvironment: 'UAT',
    stripeMode: 'uat',
    requiresDeployedSecretsByDefault: true,
    workerDeploymentTarget: 'uat',
  },
  PRD: {
    publicSite: {
      origin: 'https://blackbox-records-web.pages.dev',
      basePath: '/',
      pagesProject: 'blackbox-records-web',
    },
    publicBackendOrigin: 'https://blackboxrecordsathens.com',
    catalogVerificationPolicy: {
      applyScheduledChanges: false,
    },
    emailDeliveryPolicy: 'direct',
    emailBrand: {
      homeUrl: 'https://blackbox-records-web.pages.dev/',
      logoUrl: 'https://blackbox-records-web.pages.dev/assets/images/brand/logo-horizontal.png',
    },
    emailProviderTag: 'prd',
    nativeCheckoutEnabledByDefault: false,
    productEnvironment: 'PRD',
    stripeMode: 'prd',
    requiresDeployedSecretsByDefault: false,
    workerDeploymentTarget: 'prd',
  },
});

export function getProductEnvironmentProfile(productEnvironment: ProductEnvironment): ProductEnvironmentProfile {
  return productEnvironmentProfiles[productEnvironment];
}

export function productEnvironmentFromWorkerRuntimeTarget(
  workerRuntimeTarget: WorkerRuntimeTarget,
): ProductEnvironment {
  if (workerRuntimeTarget === 'prd') {
    return 'PRD';
  }

  if (workerRuntimeTarget === 'uat') {
    return 'UAT';
  }

  return 'LOCAL';
}

export function productEnvironmentProfileFromWorkerRuntimeTarget(
  workerRuntimeTarget: WorkerRuntimeTarget,
): ProductEnvironmentProfile {
  return getProductEnvironmentProfile(productEnvironmentFromWorkerRuntimeTarget(workerRuntimeTarget));
}

export function workerRuntimeTargetForProductEnvironment(productEnvironment: ProductEnvironment): WorkerRuntimeTarget {
  return getProductEnvironmentProfile(productEnvironment).workerDeploymentTarget;
}

export function parseProductEnvironmentCliTarget(value: string | undefined): ProductEnvironment {
  const normalized = value?.trim().toLowerCase();

  if (normalized === 'uat' || normalized === 'sandbox') {
    return 'UAT';
  }

  if (normalized === 'prd' || normalized === 'production') {
    return 'PRD';
  }

  return productEnvironmentSchema.parse(normalized?.toUpperCase());
}

export function formatProductEnvironmentLabel(productEnvironment: ProductEnvironment): string {
  return productEnvironment === 'LOCAL' ? 'Local' : productEnvironment;
}

export function productEnvironmentProfileFromBindings(
  bindings: Pick<AppBindings, 'PRODUCT_ENVIRONMENT'>,
): ProductEnvironmentProfile {
  return getProductEnvironmentProfile(productEnvironmentSchema.parse(bindings.PRODUCT_ENVIRONMENT));
}

export function isPrdLaunchApproved(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

export function isCheckoutLaunchApprovedFromBindings(
  bindings: Pick<AppBindings, 'PRODUCT_ENVIRONMENT' | 'PRD_LAUNCH_APPROVED'>,
): boolean {
  return (
    productEnvironmentProfileFromBindings(bindings).productEnvironment !== 'PRD' ||
    isPrdLaunchApproved(bindings.PRD_LAUNCH_APPROVED)
  );
}

export function areCommerceIdempotencyKeysRequired(
  bindings: Pick<AppBindings, 'COMMERCE_IDEMPOTENCY_KEYS_REQUIRED'>,
): boolean {
  return bindings.COMMERCE_IDEMPOTENCY_KEYS_REQUIRED?.trim().toLowerCase() === 'true';
}

export type AppBindings = {
  CMS_RUNTIME?: Pick<DurableObjectNamespace, 'getByName'>;
  PRODUCT_ENVIRONMENT: ProductEnvironment;
  COMMERCE_DB: D1Database;
  CF_ACCESS_POLICY_AUD?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CLOUDFLARE_ANALYTICS_API_TOKEN?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_WEB_ANALYTICS_SITE_TAG?: string;
  GOOGLE_SEARCH_CONSOLE_SITE?: string;
  GOOGLE_SEARCH_CONSOLE_CREDENTIALS?: string;
  MERCHANT_SYNC_ENABLED?: string;
  MERCHANT_ACCOUNT_ID?: string;
  MERCHANT_DATA_SOURCE_ID?: string;
  MERCHANT_SERVICE_ACCOUNT_JSON?: string;
  PRD_MERCHANT_SYNC_APPROVED?: string;
  CHECKOUT_RETURN_ORIGINS?: string;
  COMMERCE_IDEMPOTENCY_KEYS_REQUIRED?: string;
  FLAGS?: FlagshipBinding;
  NATIVE_CHECKOUT_ENABLED?: string;
  LOCAL_OPERATOR_EMAIL?: string;
  PRD_LAUNCH_APPROVED?: string;
  PRD_AVAILABILITY_ALERTS_APPROVED?: string;
  EMAIL_BRAND_HOME_URL?: string;
  EMAIL_BRAND_LOGO_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_NEWSLETTER_SEGMENT_ID?: string;
  RESEND_NEWSLETTER_TOPIC_ID?: string;
  RESEND_OPS_TO_EMAIL?: string;
  RESEND_REPLY_TO_EMAIL?: string;
  RESEND_UAT_RECIPIENT_OVERRIDE_EMAIL?: string;
  STRIPE_API_BASE_URL?: string;
  SHOWCASE_PROMOTION_CODES?: string;
  SHOWCASE_PROMOTION_EXPIRES_AT?: string;
  SHOWCASE_PROMOTION_RATE_LIMITER?: RateLimit;
  SHOWCASE_PROMOTION_SHOWS?: string;
  STRIPE_PAYMENT_METHOD_CONFIGURATION_ID: string;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET?: string;
};

export type CommerceRuntimeConfig = Omit<
  AppBindings,
  'COMMERCE_DB' | 'CMS_RUNTIME' | 'FLAGS' | 'SHOWCASE_PROMOTION_RATE_LIMITER'
>;

export function isShowcasePromotionActive(bindings: AppBindings): boolean {
  return (
    !!bindings.SHOWCASE_PROMOTION_RATE_LIMITER &&
    !!bindings.SHOWCASE_PROMOTION_CODES?.trim() &&
    Date.parse(bindings.SHOWCASE_PROMOTION_EXPIRES_AT ?? '') > Date.now()
  );
}

export function commerceRuntimeConfigFromBindings(bindings: CommerceRuntimeConfig): CommerceRuntimeConfig {
  // Include absent values so removing a Worker option clears the object's older value.
  return {
    PRODUCT_ENVIRONMENT: bindings.PRODUCT_ENVIRONMENT,
    CF_ACCESS_POLICY_AUD: bindings.CF_ACCESS_POLICY_AUD,
    CF_ACCESS_TEAM_DOMAIN: bindings.CF_ACCESS_TEAM_DOMAIN,
    CLOUDFLARE_ANALYTICS_API_TOKEN: bindings.CLOUDFLARE_ANALYTICS_API_TOKEN,
    CLOUDFLARE_ACCOUNT_ID: bindings.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_WEB_ANALYTICS_SITE_TAG: bindings.CLOUDFLARE_WEB_ANALYTICS_SITE_TAG,
    GOOGLE_SEARCH_CONSOLE_SITE: bindings.GOOGLE_SEARCH_CONSOLE_SITE,
    GOOGLE_SEARCH_CONSOLE_CREDENTIALS: bindings.GOOGLE_SEARCH_CONSOLE_CREDENTIALS,
    MERCHANT_SYNC_ENABLED: bindings.MERCHANT_SYNC_ENABLED,
    MERCHANT_ACCOUNT_ID: bindings.MERCHANT_ACCOUNT_ID,
    MERCHANT_DATA_SOURCE_ID: bindings.MERCHANT_DATA_SOURCE_ID,
    MERCHANT_SERVICE_ACCOUNT_JSON: bindings.MERCHANT_SERVICE_ACCOUNT_JSON,
    PRD_MERCHANT_SYNC_APPROVED: bindings.PRD_MERCHANT_SYNC_APPROVED,
    CHECKOUT_RETURN_ORIGINS: bindings.CHECKOUT_RETURN_ORIGINS,
    COMMERCE_IDEMPOTENCY_KEYS_REQUIRED: bindings.COMMERCE_IDEMPOTENCY_KEYS_REQUIRED,
    NATIVE_CHECKOUT_ENABLED: bindings.NATIVE_CHECKOUT_ENABLED,
    LOCAL_OPERATOR_EMAIL: bindings.LOCAL_OPERATOR_EMAIL,
    PRD_LAUNCH_APPROVED: bindings.PRD_LAUNCH_APPROVED,
    PRD_AVAILABILITY_ALERTS_APPROVED: bindings.PRD_AVAILABILITY_ALERTS_APPROVED,
    EMAIL_BRAND_HOME_URL: bindings.EMAIL_BRAND_HOME_URL,
    EMAIL_BRAND_LOGO_URL: bindings.EMAIL_BRAND_LOGO_URL,
    RESEND_API_KEY: bindings.RESEND_API_KEY,
    RESEND_FROM_EMAIL: bindings.RESEND_FROM_EMAIL,
    RESEND_NEWSLETTER_SEGMENT_ID: bindings.RESEND_NEWSLETTER_SEGMENT_ID,
    RESEND_NEWSLETTER_TOPIC_ID: bindings.RESEND_NEWSLETTER_TOPIC_ID,
    RESEND_OPS_TO_EMAIL: bindings.RESEND_OPS_TO_EMAIL,
    RESEND_REPLY_TO_EMAIL: bindings.RESEND_REPLY_TO_EMAIL,
    RESEND_UAT_RECIPIENT_OVERRIDE_EMAIL: bindings.RESEND_UAT_RECIPIENT_OVERRIDE_EMAIL,
    STRIPE_API_BASE_URL: bindings.STRIPE_API_BASE_URL,
    SHOWCASE_PROMOTION_CODES: bindings.SHOWCASE_PROMOTION_CODES,
    SHOWCASE_PROMOTION_EXPIRES_AT: bindings.SHOWCASE_PROMOTION_EXPIRES_AT,
    SHOWCASE_PROMOTION_SHOWS: bindings.SHOWCASE_PROMOTION_SHOWS,
    STRIPE_PAYMENT_METHOD_CONFIGURATION_ID: bindings.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID,
    STRIPE_SECRET_KEY: bindings.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: bindings.STRIPE_WEBHOOK_SECRET,
  };
}

export type AppEnv = {
  Bindings: AppBindings;
  Variables: RequestIdVariables & {
    operatorIdentity: OperatorIdentity;
  };
};

export type AppOpenApi = OpenAPIHono<AppEnv>;
