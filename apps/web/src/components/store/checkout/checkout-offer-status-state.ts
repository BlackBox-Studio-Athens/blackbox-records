import {
  PublicCheckoutApiError,
  type PublicCheckoutApi,
  type PublicStoreOffer,
  type StartCheckoutResponse,
  type StoreCapabilities,
} from './public-checkout-api';
import type { CartLine } from '../cart/store-cart';
import type { BoxNowLocker } from './boxnow-locker';
import { availabilityLabel } from '@/platform/lib/availability-copy';

export type CheckoutOfferInitialAvailability = {
  label: string;
  optionLabel: string | null;
  priceDisplay: string;
  canBuy: boolean;
};

export type CheckoutOfferStatusView = {
  badgeLabel: string;
  canStartCheckout: boolean;
  detail: string;
  isReady: boolean;
  promotionCodesEnabled?: true;
  statusLabel: string;
  tone: 'loading' | 'ready' | 'unavailable' | 'error';
  variantId: string | null;
};

export type CheckoutOfferLoadState =
  | {
      kind: 'ready';
      capabilities: StoreCapabilities;
      offer: PublicStoreOffer;
      variants: PublicStoreOffer[];
    }
  | {
      kind: 'error';
      message: string;
    };

export async function loadCheckoutOfferState(
  api: PublicCheckoutApi,
  storeItemSlug: string,
): Promise<CheckoutOfferLoadState> {
  try {
    const [capabilities, offer, variants] = await Promise.all([
      api.readStoreCapabilities(),
      api.readStoreOffer(storeItemSlug),
      api.readStoreOfferVariants(storeItemSlug),
    ]);

    return {
      kind: 'ready',
      capabilities,
      offer,
      variants,
    };
  } catch (error) {
    return {
      kind: 'error',
      message: readCheckoutErrorMessage(error),
    };
  }
}

export function createInitialCheckoutOfferView(
  initialAvailability: CheckoutOfferInitialAvailability,
): CheckoutOfferStatusView {
  return {
    badgeLabel: 'Checking availability',
    canStartCheckout: false,
    detail: initialAvailability.canBuy
      ? 'Confirming price and availability before payment opens.'
      : 'This item is not currently buyable.',
    isReady: false,
    statusLabel: initialAvailability.label,
    tone: 'loading',
    variantId: null,
  };
}

export function createCartCheckoutOfferView(capabilities: StoreCapabilities): CheckoutOfferStatusView {
  if (!capabilities.nativeCheckout.enabled) {
    return {
      badgeLabel: 'Checkout paused',
      canStartCheckout: false,
      detail: capabilities.nativeCheckout.unavailableReason ?? 'Checkout is temporarily unavailable.',
      isReady: false,
      statusLabel: 'Cart checkout',
      tone: 'unavailable',
      variantId: null,
    };
  }

  return {
    badgeLabel: 'Checkout ready',
    canStartCheckout: true,
    detail: 'You will finish payment on Stripe.',
    isReady: true,
    ...(capabilities.promotionCodesEnabled ? { promotionCodesEnabled: true } : {}),
    statusLabel: 'Cart checkout',
    tone: 'ready',
    variantId: null,
  };
}

export function createCheckoutOfferView(loadState: CheckoutOfferLoadState): CheckoutOfferStatusView {
  if (loadState.kind === 'error') {
    return {
      badgeLabel: 'Checkout unavailable',
      canStartCheckout: false,
      detail: loadState.message,
      isReady: false,
      statusLabel: 'Checkout unavailable',
      tone: 'error',
      variantId: null,
    };
  }

  if (loadState.offer.catalogStatus !== 'ready') {
    // Zero-stock lines reuse the item page's state label; a technical pause has none.
    const statusLabel =
      loadState.offer.catalogStatus === 'sold_out'
        ? (availabilityLabel(loadState.offer.availability.state) ?? '')
        : loadState.offer.availability.label;
    return {
      badgeLabel: statusLabel || 'Not available',
      canStartCheckout: false,
      detail: 'This item is not eligible for checkout right now.',
      isReady: false,
      statusLabel,
      tone: 'unavailable',
      variantId: loadState.offer.variantId,
    };
  }

  if (!loadState.offer.variantId.trim()) {
    return {
      badgeLabel: 'Checkout unavailable',
      canStartCheckout: false,
      detail: 'Checkout is not ready for this item yet.',
      isReady: false,
      statusLabel: loadState.offer.availability.label,
      tone: 'error',
      variantId: null,
    };
  }

  if (!loadState.capabilities.nativeCheckout.enabled) {
    return {
      badgeLabel: 'Checkout paused',
      canStartCheckout: false,
      detail: loadState.capabilities.nativeCheckout.unavailableReason ?? 'Checkout is temporarily unavailable.',
      isReady: false,
      statusLabel: loadState.offer.availability.label,
      tone: 'unavailable',
      variantId: loadState.offer.variantId,
    };
  }

  return {
    badgeLabel: 'Checkout ready',
    canStartCheckout: true,
    detail: 'You will finish payment on Stripe.',
    isReady: true,
    ...(loadState.capabilities.promotionCodesEnabled ? { promotionCodesEnabled: true } : {}),
    statusLabel: loadState.offer.availability.label,
    tone: 'ready',
    variantId: loadState.offer.variantId,
  };
}

type ShowcaseCheckout = NonNullable<StartCheckoutResponse['showcase']>;

export type HostedCheckoutStartState =
  | {
      checkoutUrl: string;
      kind: 'redirect';
    }
  | {
      checkoutUrl: string;
      kind: 'showcase';
      showcase: ShowcaseCheckout;
    }
  | {
      code?: string;
      kind: 'error';
      message: string;
    };

export type HostedCheckoutStartInput = {
  api: PublicCheckoutApi;
  lines?: CartLine[];
  /** The chosen BOX NOW locker, or `fallback` when the map was unavailable. */
  locker?: BoxNowLocker | 'fallback';
  newsletterOptIn?: boolean;
  promotionCode?: string;
  idempotencyKey?: string;
  storeItemSlug: string;
  variantId: string;
};

export async function startHostedCheckout({
  api,
  lines,
  locker,
  newsletterOptIn = false,
  promotionCode,
  idempotencyKey,
  storeItemSlug,
  variantId,
}: HostedCheckoutStartInput): Promise<HostedCheckoutStartState> {
  try {
    const checkoutLines =
      lines && lines.length > 0
        ? lines.map((line) => ({
            quantity: line.quantity,
            storeItemSlug: line.storeItemSlug,
            variantId: line.variantId,
          }))
        : [];
    const checkoutRequest = {
      ...(checkoutLines.length > 0 ? { lines: checkoutLines } : {}),
      ...(newsletterOptIn ? { newsletterOptIn: true } : {}),
      ...(promotionCode?.trim() ? { promotionCode: promotionCode.trim().toUpperCase() } : {}),
      ...(locker === 'fallback' ? { lockerFallback: true as const } : locker ? { shippingLocker: locker } : {}),
      storeItemSlug,
      variantId,
    };
    const { checkoutUrl, showcase } = idempotencyKey
      ? await api.startCheckout(checkoutRequest, idempotencyKey)
      : await api.startCheckout(checkoutRequest);

    if (typeof checkoutUrl !== 'string' || !checkoutUrl.trim()) {
      return {
        kind: 'error',
        message: 'Stripe checkout could not be opened. Please retry shortly.',
      };
    }

    if (checkoutRequest.promotionCode && isShowcaseCheckout(showcase)) {
      return { checkoutUrl, kind: 'showcase', showcase };
    }
    return {
      checkoutUrl,
      kind: 'redirect',
    };
  } catch (error) {
    const code = error instanceof PublicCheckoutApiError ? readCheckoutErrorCode(error) : undefined;
    return {
      ...(code ? { code } : {}),
      kind: 'error',
      message: readCheckoutErrorMessage(error),
    };
  }
}

function isShowcaseCheckout(value: ShowcaseCheckout | undefined): value is ShowcaseCheckout {
  return (
    !!value &&
    (value.volume === 'vol-i' || value.volume === 'vol-ii') &&
    value.currencyCode === 'EUR' &&
    Number.isSafeInteger(value.amountDiscountMinor) &&
    value.amountDiscountMinor > 0 &&
    Number.isSafeInteger(value.amountTotalMinor) &&
    value.amountTotalMinor > 0 &&
    typeof value.expiresAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value.expiresAt) &&
    Number.isFinite(Date.parse(value.expiresAt))
  );
}

function readCheckoutErrorCode(error: PublicCheckoutApiError): string | undefined {
  if (!error.body || typeof error.body !== 'object') return undefined;
  const code = (error.body as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function readCheckoutErrorMessage(error: unknown): string {
  if (error instanceof PublicCheckoutApiError) {
    return error.message;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return 'Could not load checkout status.';
}
