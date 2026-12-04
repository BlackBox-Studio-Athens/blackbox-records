import type { CheckoutOrderLineRecord, ShippingLockerSnapshot } from '../../../domain/commerce/repositories/spi';
import type {
  CartQuantity,
  CheckoutSessionId,
  PaymentIntentId,
  ShopperPreorder,
  StoreItemSlug,
  StoreStockAvailability,
  StripePriceId,
  VariantId,
} from '../../../domain/commerce';
import type { OrderStatus } from '../../../domain/commerce/repositories/spi';
import type { StoreOfferPrice } from '../catalog-sync';
import type { AcceptedMonetaryPolicy } from '../../../domain/commerce';

export type StoreOfferCatalogStatus = 'catalog_drift' | 'ready' | 'sold_out';

// Names the exact checkbox text every surface shows (web NEWSLETTER_CONSENT_LABEL); new wording needs a new version.
export const NEWSLETTER_CONSENT_COPY_VERSION = 'blackbox-newsletter-v1';
export const SHOWCASE_PROMOTION_COUPON_ID = 'bbr-december-2026-showcase';

type StoreOfferIdentity = {
  storeItemSlug: StoreItemSlug;
  variantId: VariantId;
};

export type StoreOffer = StoreOfferIdentity &
  (
    | {
        availability: { label: string; status: 'available' };
        canCheckout: true;
        catalogStatus: 'ready';
        lowStockQuantity?: number;
        preorder: ShopperPreorder | null;
        price: StoreOfferPrice;
      }
    | {
        availability: { label: string; state: Exclude<StoreStockAvailability, 'stocked'>; status: 'sold_out' };
        canCheckout: false;
        catalogStatus: 'sold_out';
        expectedMonth?: string;
        price: null;
      }
    | {
        availability: { label: string; status: 'unavailable' };
        canCheckout: false;
        catalogStatus: 'catalog_drift';
        price: null;
      }
  );

export type StoreOfferAvailability = StoreOffer['availability'];

export type HostedCheckoutSessionRequest = {
  monetaryPolicy?: AcceptedMonetaryPolicy;
  cancelUrl: string;
  checkoutExpiresAt: Date;
  lineItems?: CheckoutSessionLineItem[];
  newsletterOptIn?: boolean;
  orderId: string;
  showcasePromotion?: true;
  successUrl: string;
  storeItemSlug?: StoreItemSlug;
  stripePriceId?: StripePriceId;
  variantId?: VariantId;
};

export type CheckoutSessionLineItem = {
  preorder?: CheckoutOrderLineRecord['preorder'];
  displayName: string;
  lineAmountMinor: number | null;
  optionLabel: string | null;
  quantity: CartQuantity;
  storeItemSlug: StoreItemSlug;
  stripePriceId: StripePriceId;
  unitAmountMinor: number | null;
  variantId: VariantId;
};

export type FinalizedCheckoutSessionLineItem = {
  appliedTaxCount?: number | null;
  customAmountValid?: boolean;
  lineVatMinor?: number | null;
  taxRatePercent?: number | null;
  currencyCode?: string | null;
  taxInclusive?: boolean;
  discountMinor?: number | null;
  lineAmountMinor: number | null;
  quantity: CartQuantity;
  stripePriceId: StripePriceId;
};

export type HostedCheckoutSession = {
  checkoutExpiresAt: Date;
  checkoutSessionId: CheckoutSessionId;
  checkoutUrl: string;
  showcaseSummary?: PreparedShowcaseCheckout;
};

export type PreparedShowcaseCheckout = {
  amountDiscountMinor: number;
  amountTotalMinor: number;
  currencyCode: 'EUR';
  deliveryAmountMinor: number;
  expiresAt: string;
};

export type StripeCheckoutSessionStatus = 'open' | 'complete' | 'expired' | null;

export type StripeCheckoutPaymentStatus = 'paid' | 'unpaid' | 'no_payment_required';

export type StripeCheckoutCustomerSnapshot = {
  email: string | null;
  name: string | null;
  phone: string | null;
};

export type StripeCheckoutAddressSnapshot = {
  city: string | null;
  country: string | null;
  line1: string | null;
  line2: string | null;
  postalCode: string | null;
  state: string | null;
};

export type StripeCheckoutSessionState = {
  monetary?: {
    automaticTaxEnabled?: boolean | null;
    deliveryAppliedTaxCount?: number | null;
    automaticTaxStatus: string | null;
    deliveryGrossMinor: number | null;
    deliveryVatMinor: number | null;
    totalVatMinor: number | null;
    discountMinor: number | null;
    showcasePromotionVerified?: boolean;
    parcelTier: string | null;
    policyReference: string | null;
  } | null;
  amountTotalMinor: number | null;
  checkoutSessionId: CheckoutSessionId;
  checkoutUrl?: string | null;
  currencyCode: string | null;
  customer: StripeCheckoutCustomerSnapshot;
  newsletterConsentCopyVersion: string | null;
  newsletterOptIn: boolean;
  orderId?: string | null;
  paymentStatus: StripeCheckoutPaymentStatus;
  shippingAddress: StripeCheckoutAddressSnapshot | null;
  shippingRecipientName: string | null;
  showcaseSummary?: PreparedShowcaseCheckout;
  stripePaymentIntentId?: PaymentIntentId | null;
  status: StripeCheckoutSessionStatus;
};

export type CheckoutState = {
  checkoutSessionId: CheckoutSessionId;
  orderSnapshot?: {
    reference: string;
    lines: {
      displayName: string;
      optionLabel: string | null;
      quantity: number;
      storeItemSlug: string;
      preorder: ShopperPreorder | null;
    }[];
  };
  orderStatus: OrderStatus | null;
  paymentStatus: StripeCheckoutPaymentStatus;
  preorder: ShopperPreorder | null;
  shippingLocker: ShippingLockerSnapshot | null;
  state: 'open' | 'paid' | 'processing' | 'expired' | 'unknown';
  status: StripeCheckoutSessionStatus;
};

export interface CheckoutGateway {
  createHostedCheckoutSession(request: HostedCheckoutSessionRequest): Promise<HostedCheckoutSession>;
  expireHostedCheckoutSession(checkoutSessionId: CheckoutSessionId): Promise<StripeCheckoutSessionState>;
  readCheckoutSessionLineItems(checkoutSessionId: CheckoutSessionId): Promise<FinalizedCheckoutSessionLineItem[]>;
  readCheckoutSession(checkoutSessionId: CheckoutSessionId): Promise<StripeCheckoutSessionState>;
}
