import { useEffect, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { LoadingButtonContent, LoadingInline } from '@/components/ui/loading-feedback';
import { createPublicCheckoutApi, type PublicCheckoutApi } from '@/components/store/checkout/public-checkout-api';
import { readStoreCartState, type CartLine, type CartLineItemSnapshot } from '@/components/store/cart/store-cart';
import { CHECKOUT_CART_UPDATED_EVENT } from '@/components/store/cart/store-cart-events';
import { PreorderCartNotice } from '@/components/store/cart/PreorderCartNotice';
import InternationalOrderNotice from '@/components/store/cart/InternationalOrderNotice';
import { cn } from '@/components/ui/utils';
import {
  createCartCheckoutOfferView,
  createCheckoutOfferView,
  createInitialCheckoutOfferView,
  loadCheckoutOfferState,
  startHostedCheckout,
  type CheckoutOfferInitialAvailability,
  type CheckoutOfferStatusView,
  type HostedCheckoutStartState,
} from './checkout-offer-status-state';
import { DeliverySummary, formatCheckoutMoney, useDeliveryQuote } from './DeliverySummary';
import PurchaseInformation, { NEWSLETTER_CONSENT_LABEL, PrivacyLink } from '@/platform/components/PurchaseInformation';
import { createCheckoutShippingGateView } from './checkout-shipping-step-state';
import { createCartLineItemSnapshotFromWorkerOffer, type StoreItemCartSeed } from './StoreItemPurchaseActions';
import { checkoutAttemptFingerprint, clearCheckoutAttempt, getOrCreateCheckoutAttempt } from './checkout-attempt';
import CheckoutLockerPanel, { type CheckoutLockerChoice } from './CheckoutLockerPanel';
import { ShowcaseCheckoutReveal } from './ShowcaseCheckoutReveal';
import { BOXNOW_LOCKER_CHOSEN_EVENT } from './boxnow-locker';

export const LOCKER_REQUIRED_COPY = 'Choose a locker above to continue.';

interface CheckoutOfferStatusProps {
  checkoutClientMode?: string;
  fallbackCartSeed?: StoreItemCartSeed | null;
  fallbackLineItem?: CartLineItemSnapshot | null;
  initialAvailability: CheckoutOfferInitialAvailability;
  showReviewSiteMarker?: boolean;
  storeItemSlug?: string;
  api?: PublicCheckoutApi;
}

type PreparedShowcase = Extract<HostedCheckoutStartState, { kind: 'showcase' }> & {
  fingerprint: string;
  attemptId: string;
};
type CheckoutPaymentPhase = 'idle' | 'preparing' | 'opening';

function promotionFingerprint(attempt: Parameters<typeof checkoutAttemptFingerprint>[0], code: string) {
  return JSON.stringify([checkoutAttemptFingerprint(attempt), code]);
}

export const STRIPE_CHECKOUT_CTA_COPY = 'Continue to Payment';
export const STRIPE_CHECKOUT_BADGE_SRC = `${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}/assets/vendor/stripe/powered-by-stripe.svg`;

export function createStripeCheckoutCtaView(isStartingCheckout: boolean) {
  return {
    badgeSrc: isStartingCheckout ? null : STRIPE_CHECKOUT_BADGE_SRC,
    label: isStartingCheckout ? 'Opening Stripe Checkout' : STRIPE_CHECKOUT_CTA_COPY,
  };
}

export const WAITING_FOR_SHIPPING_QUOTE_COPY = 'Waiting for shipping quote';

// Fill means ready: Pay stays charcoal and says what it waits for, then fills to ink with the amount.
export function createPayControlView({
  hasQuote,
  isStartingCheckout,
  quoteLoading,
  quoteTotalDisplay,
}: {
  hasQuote: boolean;
  isStartingCheckout: boolean;
  quoteLoading: boolean;
  quoteTotalDisplay: string | null;
}) {
  const cta = createStripeCheckoutCtaView(isStartingCheckout);
  const isReady = hasQuote && !quoteLoading;
  const isWaitingForQuote = quoteLoading && !isStartingCheckout;

  return {
    amountDisplay: isReady && !isStartingCheckout ? quoteTotalDisplay : null,
    badgeSrc: isReady ? cta.badgeSrc : null,
    isWaitingForQuote,
    label: isWaitingForQuote ? WAITING_FOR_SHIPPING_QUOTE_COPY : cta.label,
    variant: isReady ? ('default' as const) : ('outline' as const),
  };
}

export default function CheckoutOfferStatus({
  api,
  checkoutClientMode = import.meta.env.PUBLIC_CHECKOUT_CLIENT_MODE,
  fallbackCartSeed = null,
  fallbackLineItem = null,
  initialAvailability,
  showReviewSiteMarker = false,
  storeItemSlug,
}: CheckoutOfferStatusProps) {
  const [view, setView] = useState<CheckoutOfferStatusView>(() => createInitialCheckoutOfferView(initialAvailability));
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutAttemptTerminal, setCheckoutAttemptTerminal] = useState(false);
  const [paymentPhase, setPaymentPhase] = useState<CheckoutPaymentPhase>('idle');
  const isStartingCheckout = paymentPhase !== 'idle';
  const [isNewsletterOptedIn, setIsNewsletterOptedIn] = useState(false);
  const [promotionOpen, setPromotionOpen] = useState(false);
  const [promotionInput, setPromotionInput] = useState('');
  const [promotionError, setPromotionError] = useState<string | null>(null);
  const promotionAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const [preparedShowcase, setPreparedShowcase] = useState<PreparedShowcase | null>(null);
  const navigatingToPayment = useRef(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [cartLines, setCartLines] = useState<CartLine[]>();
  const [workerFallbackLineItem, setWorkerFallbackLineItem] = useState<CartLineItemSnapshot | null>(fallbackLineItem);
  const [lockerChoice, setLockerChoice] = useState<CheckoutLockerChoice>({ kind: 'none' });
  const hasLockerChoice = lockerChoice.kind !== 'none';
  const shippingGateView = createCheckoutShippingGateView(checkoutClientMode);
  const isCartLoading =
    cartLines === undefined || (!cartLines.length && Boolean(storeItemSlug) && view.tone === 'loading');
  const reviewLines = isCartLoading
    ? []
    : cartLines?.length
      ? cartLines
      : workerFallbackLineItem
        ? [workerFallbackLineItem]
        : [];
  const hasCheckoutLine = reviewLines.length > 0;
  const delivery = useDeliveryQuote(
    cartLines?.length
      ? cartLines
      : !isCartLoading && workerFallbackLineItem
        ? [
            {
              storeItemSlug: workerFallbackLineItem.storeItemSlug,
              variantId: workerFallbackLineItem.variantId,
              quantity: 1,
            },
          ]
        : [],
  );

  const payView = createPayControlView({
    hasQuote: Boolean(delivery.quote),
    isStartingCheckout,
    quoteLoading: delivery.loading,
    quoteTotalDisplay: delivery.totalDisplay,
  });
  const canShowPayment = view.canStartCheckout && shippingGateView.canContinueToPayment && hasCheckoutLine;
  const reviewSitePaymentNotice =
    showReviewSiteMarker && canShowPayment ? 'Test checkout. No real payment will be taken.' : undefined;
  const merchandiseGrossMinor = delivery.quote?.merchandiseGrossMinor;
  const canEnterPromotion =
    view.promotionCodesEnabled === true && merchandiseGrossMinor !== null && merchandiseGrossMinor !== undefined;
  const canShowPromotion = canEnterPromotion || (view.promotionCodesEnabled === true && delivery.loading);
  const promotionCode = canEnterPromotion ? promotionInput.trim().toUpperCase() : '';
  const isApplyingPromo = Boolean(promotionCode) && paymentPhase === 'preparing';
  const payLabel =
    promotionCode && !payView.isWaitingForQuote && paymentPhase !== 'opening'
      ? isApplyingPromo
        ? 'Applying code'
        : 'Apply code and continue'
      : payView.label;
  const currentAttempt = preparedShowcase && cartLines ? checkoutAttemptFor(cartLines) : null;
  const activeShowcase =
    preparedShowcase &&
    currentAttempt &&
    preparedShowcase.fingerprint === promotionFingerprint(currentAttempt, promotionCode)
      ? preparedShowcase
      : null;
  const showPromotionEntry = canShowPromotion && !activeShowcase;
  const badgeLabel = isCartLoading
    ? 'Loading your cart'
    : !hasCheckoutLine
      ? 'Cart is empty'
      : view.canStartCheckout && (delivery.loading || !delivery.quote)
        ? delivery.loading
          ? 'Checking delivery'
          : delivery.error === 'temporary'
            ? 'Delivery check failed'
            : 'Delivery unavailable'
        : view.canStartCheckout
          ? 'Ready'
          : view.badgeLabel;
  const badgeClassName = cn(
    'checkout-review__badge rounded-none',
    view.tone === 'ready' && 'border-foreground/30 bg-background/70 text-foreground',
    view.tone === 'unavailable' && 'border-border/70 bg-background/70 text-muted-foreground',
    view.tone === 'error' && 'border-flint-700 bg-flint-surface text-flint-300',
    view.tone === 'loading' && 'border-border/70 bg-background/50 text-muted-foreground',
  );

  useEffect(() => {
    let isActive = true;
    const checkoutApi = api ?? createPublicCheckoutApi();

    async function loadOffer() {
      if (!storeItemSlug) {
        try {
          const capabilities = await checkoutApi.readStoreCapabilities();
          if (isActive) setView(createCartCheckoutOfferView(capabilities));
        } catch {
          if (isActive) {
            setView(createCheckoutOfferView({ kind: 'error', message: 'Could not load checkout status.' }));
          }
        }
        return;
      }

      const loadState = await loadCheckoutOfferState(checkoutApi, storeItemSlug);

      if (isActive) {
        setView(createCheckoutOfferView(loadState));
        setWorkerFallbackLineItem(
          loadState.kind === 'ready'
            ? (createCartLineItemSnapshotFromWorkerOffer(fallbackCartSeed, loadState.offer) ?? fallbackLineItem)
            : fallbackLineItem,
        );
      }
    }

    void loadOffer();

    return () => {
      isActive = false;
    };
  }, [api, fallbackCartSeed, fallbackLineItem, storeItemSlug]);

  useEffect(() => {
    function syncCartState() {
      setCartLines(readStoreCartState(window.localStorage).lines);
      clearCheckoutError();
    }

    syncCartState();
    window.addEventListener(CHECKOUT_CART_UPDATED_EVENT, syncCartState);

    return () => {
      window.removeEventListener(CHECKOUT_CART_UPDATED_EVENT, syncCartState);
    };
  }, []);

  // Back from Stripe can restore this page from the back/forward cache mid-redirect; Pay must work again.
  // The stored idempotency key makes a second press resume the same Worker checkout attempt.
  useEffect(() => {
    function resetRestoredCheckout(event: PageTransitionEvent) {
      if (event.persisted) {
        navigatingToPayment.current = false;
        setPaymentPhase('idle');
      }
    }
    window.addEventListener('pageshow', resetRestoredCheckout);
    return () => window.removeEventListener('pageshow', resetRestoredCheckout);
  }, []);

  function changeLocker(next: CheckoutLockerChoice) {
    setLockerChoice(next);
    clearCheckoutError();
    window.dispatchEvent(
      new CustomEvent(BOXNOW_LOCKER_CHOSEN_EVENT, { detail: next.kind === 'locker' ? next.locker : null }),
    );
  }

  function checkoutAttemptFor(lines: CartLine[]) {
    const primaryLine = lines[0] ?? workerFallbackLineItem;
    const variantId = lines[0]?.variantId ?? view.variantId;
    if (!primaryLine || !variantId || lockerChoice.kind === 'none') return null;
    return {
      lines,
      locker: lockerChoice.kind === 'locker' ? lockerChoice.locker : ('fallback' as const),
      newsletterOptIn: isNewsletterOptedIn,
      storeItemSlug: primaryLine.storeItemSlug,
      variantId,
    };
  }

  function openPreparedPayment(checkoutUrl: string) {
    if (navigatingToPayment.current) return;
    navigatingToPayment.current = true;
    setPaymentPhase('opening');
    try {
      window.location.assign(checkoutUrl);
    } catch {
      navigatingToPayment.current = false;
      setPaymentPhase('idle');
      setCheckoutError('Stripe checkout could not be opened. Please retry shortly.');
    }
  }

  function continueShowcase(prepared: PreparedShowcase) {
    const lines = readStoreCartState(window.localStorage).lines;
    const attempt = checkoutAttemptFor(lines);
    if (!attempt || prepared.fingerprint !== promotionFingerprint(attempt, promotionCode)) {
      setCartLines(lines);
      setPreparedShowcase(null);
      setCheckoutError('Your checkout changed. Review your order before continuing.');
      reviewHeading.current?.focus();
      return;
    }
    if (Date.parse(prepared.showcase.expiresAt) <= Date.now()) {
      promotionAttempt.current = null;
      setPreparedShowcase(null);
      setCheckoutError('This payment session expired. Apply your code again to continue.');
      reviewHeading.current?.focus();
      return;
    }
    openPreparedPayment(prepared.checkoutUrl);
  }

  async function handleStartCheckout() {
    if (isStartingCheckout || !delivery.quote || delivery.loading || !hasLockerChoice) return;
    if (promotionCode && !/^BBR-[A-Z0-9]{3}$/.test(promotionCode)) {
      setPromotionOpen(true);
      setPromotionError('Enter BBR- followed by the three characters on your card.');
      return;
    }
    const checkoutApi = api ?? createPublicCheckoutApi();

    const currentCartLines = readStoreCartState(window.localStorage).lines;
    if (currentCartLines.length === 0 && !workerFallbackLineItem) {
      setCheckoutError('Add a priced item to the cart before checkout.');
      return;
    }

    const checkoutAttempt = checkoutAttemptFor(currentCartLines);
    if (!checkoutAttempt) {
      setCheckoutError('Checkout is not ready for this item yet.');
      return;
    }

    setCheckoutError(null);
    setPromotionError(null);
    setCheckoutAttemptTerminal(false);
    setPaymentPhase('preparing');

    const fingerprint = promotionCode ? promotionFingerprint(checkoutAttempt, promotionCode) : null;
    let idempotencyKey: string;
    if (fingerprint) {
      if (promotionAttempt.current?.fingerprint !== fingerprint) {
        promotionAttempt.current = { fingerprint, id: crypto.randomUUID() };
      }
      idempotencyKey = promotionAttempt.current.id;
    } else {
      idempotencyKey = getOrCreateCheckoutAttempt(checkoutAttempt);
    }
    const checkoutState = await startHostedCheckout({
      ...checkoutAttempt,
      api: checkoutApi,
      idempotencyKey,
      promotionCode,
    });

    if (checkoutState.kind !== 'error') {
      if (checkoutState.kind === 'showcase' && fingerprint) {
        setPreparedShowcase({ ...checkoutState, fingerprint, attemptId: idempotencyKey });
        setPaymentPhase('idle');
      } else {
        openPreparedPayment(checkoutState.checkoutUrl);
      }
      return;
    }

    if (checkoutState.code === 'promotion_unavailable' || checkoutState.code === 'promotion_rate_limited') {
      setPromotionOpen(true);
      setPromotionError(checkoutState.message);
    } else {
      setCheckoutError(checkoutState.message);
    }
    setCheckoutAttemptTerminal(checkoutState.code === 'checkout_attempt_terminal');
    setPaymentPhase('idle');
  }

  function clearCheckoutError() {
    setCheckoutError(null);
    setCheckoutAttemptTerminal(false);
  }

  return (
    <div className="checkout-review__stack lg:gap-1!">
      {(isCartLoading || hasCheckoutLine) && (
        <CheckoutLockerPanel choice={lockerChoice} onChange={changeLocker} disabled={isStartingCheckout} />
      )}
      <Card
        className="checkout-review__panel rounded-none shadow-none"
        data-checkout-offer-status
        aria-busy={isCartLoading}
      >
        <CardContent className="checkout-review__panel-content lg:gap-2! lg:py-4!">
          <div className="checkout-review__panel-heading">
            <h2 className="checkout-review__panel-title" ref={reviewHeading} tabIndex={-1}>
              Review and Pay
            </h2>
            <Badge variant="outline" className={badgeClassName}>
              {badgeLabel}
            </Badge>
          </div>

          {(isCartLoading || hasCheckoutLine) && (
            <DeliverySummary
              {...delivery}
              loading={isCartLoading || delivery.loading}
              beforePromotion={!!promotionCode}
            />
          )}
          <PreorderCartNotice lines={reviewLines} />
          {hasCheckoutLine && (
            <InternationalOrderNotice
              variant="card"
              borderTone="neutral"
              itemTitles={reviewLines.map((line) => line.title)}
            />
          )}

          <div className="checkout-review__actions lg:gap-2!">
            {!view.canStartCheckout && <p className="checkout-review__note">{view.detail}</p>}
            {view.tone === 'loading' && (
              <LoadingInline
                className="text-xs uppercase tracking-[0.16em] text-muted-foreground"
                label="Confirming price and availability"
              />
            )}

            {canShowPayment ? (
              <>
                <div className={cn('grid gap-4', showPromotionEntry && 'lg:grid-cols-[2fr_3fr] lg:items-start')}>
                  {showPromotionEntry && (
                    <details open={promotionOpen} onToggle={(event) => setPromotionOpen(event.currentTarget.open)}>
                      <summary className="min-h-11 cursor-pointer content-center text-xs underline underline-offset-3">
                        Add a promo code
                      </summary>
                      <div className="space-y-2 pt-1 text-sm">
                        <label className="font-medium" htmlFor="checkout-promotion">
                          Promo code (optional)
                        </label>
                        <Input
                          id="checkout-promotion"
                          value={promotionInput}
                          disabled={isStartingCheckout || !canEnterPromotion}
                          autoCapitalize="characters"
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={16}
                          aria-invalid={!!promotionError}
                          aria-describedby={promotionError ? 'checkout-promotion-error' : 'checkout-promotion-hint'}
                          onChange={(event) => {
                            setPromotionInput(event.currentTarget.value);
                            setPromotionError(null);
                            clearCheckoutError();
                          }}
                        />
                        {promotionError ? (
                          <p id="checkout-promotion-error" className="text-xs text-flint-300" role="alert">
                            {promotionError}
                          </p>
                        ) : (
                          <p id="checkout-promotion-hint" className="text-xs text-muted-foreground">
                            Apply your code to see your discount before payment.
                          </p>
                        )}
                      </div>
                    </details>
                  )}
                  <div className="checkout-review__newsletter">
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 accent-foreground"
                        checked={isNewsletterOptedIn}
                        disabled={isStartingCheckout}
                        onChange={(event) => setIsNewsletterOptedIn(event.currentTarget.checked)}
                      />
                      <span>{NEWSLETTER_CONSENT_LABEL}</span>
                    </label>
                    <PrivacyLink />
                  </div>
                </div>

                {reviewSitePaymentNotice && !activeShowcase && (
                  <p
                    className="text-xs font-semibold leading-relaxed text-foreground"
                    data-review-site-checkout-warning
                  >
                    {reviewSitePaymentNotice}
                  </p>
                )}

                {activeShowcase ? (
                  <ShowcaseCheckoutReveal
                    key={activeShowcase.attemptId}
                    selectionSeed={activeShowcase.attemptId}
                    volume={activeShowcase.showcase.volume}
                    savingsText={formatCheckoutMoney(activeShowcase.showcase.amountDiscountMinor)}
                    totalText={formatCheckoutMoney(activeShowcase.showcase.amountTotalMinor)}
                    {...(reviewSitePaymentNotice ? { paymentNotice: reviewSitePaymentNotice } : {})}
                    onContinue={() => continueShowcase(activeShowcase)}
                  />
                ) : (
                  <div className="checkout-review__payment-handoff">
                    <Button
                      type="button"
                      variant={payView.variant}
                      className={cn(
                        'checkout-review__pay whitespace-normal',
                        payView.isWaitingForQuote && 'text-muted-foreground disabled:opacity-100',
                      )}
                      disabled={isStartingCheckout || delivery.loading || !delivery.quote || !hasLockerChoice}
                      aria-describedby={hasLockerChoice ? undefined : 'checkout-locker-required'}
                      aria-busy={isStartingCheckout || payView.isWaitingForQuote ? 'true' : undefined}
                      data-checkout-pay-state={payView.variant === 'default' ? 'ready' : 'waiting'}
                      onClick={() => {
                        void handleStartCheckout();
                      }}
                    >
                      {isStartingCheckout || payView.isWaitingForQuote ? (
                        <LoadingButtonContent label={payLabel} />
                      ) : (
                        <>
                          <span className="min-w-0 leading-tight">{payLabel}</span>
                          {payView.amountDisplay && (
                            <span className="sr-only" aria-hidden="true" data-checkout-pay-amount>
                              {payView.amountDisplay}
                            </span>
                          )}
                        </>
                      )}
                    </Button>
                    {!hasLockerChoice && (
                      <p className="checkout-review__note" id="checkout-locker-required">
                        {LOCKER_REQUIRED_COPY}
                      </p>
                    )}
                    <div className="checkout-review__stripe-badge">
                      {payView.badgeSrc && hasLockerChoice && (
                        <img
                          src={payView.badgeSrc}
                          alt="Powered by Stripe"
                          width="150"
                          height="34"
                          data-checkout-stripe-badge
                        />
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isCartLoading
                  ? 'Loading your cart…'
                  : !hasCheckoutLine
                    ? 'Add a priced item to the cart before checkout.'
                    : view.canStartCheckout
                      ? 'Stripe opens after checkout is ready.'
                      : 'Payment opens after price and availability are confirmed.'}
              </p>
            )}

            {(isCartLoading || hasCheckoutLine) && <PurchaseInformation presentation="checkout-support" />}

            {checkoutError && (
              <div className="space-y-3">
                <p
                  className="border border-flint-700 bg-flint-surface p-3 text-xs leading-relaxed text-flint-300"
                  role="alert"
                >
                  <span className="form-error-label">Error</span>
                  {checkoutError}
                </p>
                {checkoutAttemptTerminal && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      clearCheckoutAttempt();
                      promotionAttempt.current = null;
                      setCheckoutAttemptTerminal(false);
                      setCheckoutError(null);
                    }}
                  >
                    Start a new checkout
                  </Button>
                )}
              </div>
            )}

            {isStartingCheckout && (
              <p className="text-xs leading-relaxed text-muted-foreground" aria-live="polite">
                {isApplyingPromo
                  ? 'Checking the promo code and preparing payment.'
                  : 'Opening Stripe Checkout. Keep this tab open while the secure payment page loads.'}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
