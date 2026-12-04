import {
  expect,
  expectNoHorizontalOverflow,
  rememberLocker,
  test,
  useRememberedLocker,
  waitForIsland,
} from './fixtures';

const line = {
  availabilityLabel: 'In stock',
  image: null,
  imageAlt: null,
  optionLabel: 'Vinyl',
  priceAmountMinor: 2800,
  priceCurrencyCode: 'EUR',
  priceDisplay: '€28.00',
  priceKind: 'fixed',
  quantity: 1,
  storeItemSlug: 'disintegration-black-vinyl-lp',
  subtitle: 'Afterwise',
  title: 'Disintegration',
  variantId: 'disintegration-black-vinyl-lp_standard',
};

for (const { path, volume, title, width } of [
  { path: 'store/checkout/', volume: 'vol-i', title: 'Showcase Vol. I', width: 390 },
  { path: 'store/disintegration-black-vinyl-lp/checkout/', volume: 'vol-ii', title: 'Showcase Vol. II', width: 320 },
] as const) {
  test(`prepares ${title} at ${width}px and continues to the same payment @phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(
      (item) => localStorage.setItem('blackbox.storeCart.v2', JSON.stringify({ lines: [item] })),
      line,
    );
    await rememberLocker(page);
    await page.route('**/api/store/capabilities', (route) =>
      route.fulfill({
        json: { nativeCheckout: { enabled: true, unavailableReason: null }, promotionCodesEnabled: true },
      }),
    );
    await page.route('**/api/store/delivery-quote', (route) => {
      const { lines } = route.request().postDataJSON();
      const gross = lines[0].quantity * 2800;
      return route.fulfill({
        json: {
          quote: {
            tier: 'small',
            amountMinor: 250,
            currencyCode: 'EUR',
            merchandiseGrossMinor: gross,
            totalAmountMinor: gross + 250,
          },
        },
      });
    });

    const checkoutUrl = `https://checkout.stripe.test/prepared/${volume}?fixture=exact`;
    const codes: unknown[] = [];
    await page.route('**/api/checkout/sessions', (route) => {
      codes.push(route.request().postDataJSON().promotionCode);
      return route.fulfill({
        json: {
          checkoutUrl,
          showcase: {
            volume,
            amountDiscountMinor: 420,
            amountTotalMinor: 2630,
            currencyCode: 'EUR',
            expiresAt: new Date(Date.now() + 900_000).toISOString(),
          },
        },
      });
    });
    const paymentRequests: string[] = [];
    await page.route('https://checkout.stripe.test/**', (route) => {
      paymentRequests.push(route.request().url());
      // Keep the checkout document alive so we can exercise the back/forward restore it normally receives.
      return route.fulfill({ status: 204 });
    });
    await page.route('https://bandcamp.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<button>Play</button>' }),
    );

    await page.goto(path);
    await waitForIsland(page, 'CheckoutOfferStatus');
    await useRememberedLocker(page);
    const checkout = page.locator('[data-checkout-offer-status]');
    const reveal = checkout.locator('[data-showcase-checkout-reveal]');
    const embed = page.locator('iframe[src*="bandcamp.com"]');
    const initialPay = checkout.getByRole('button', { name: 'Continue to Payment', exact: true });
    await expect(initialPay).toBeEnabled();
    await expect(reveal).toHaveCount(0);
    await expect(embed).toHaveCount(0);
    await checkout.getByText('Add a promo code', { exact: true }).click();
    await checkout.getByRole('textbox', { name: 'Promo code (optional)', exact: true }).fill('bbr-t7x');
    const applyCode = checkout.getByRole('button', { name: 'Apply code and continue', exact: true });
    await applyCode.click();

    const heading = reveal.getByRole('heading', { name: title, exact: true });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    await expect(reveal).toContainText('€4.20');
    await expect(reveal).toContainText('€26.30');
    await expect(checkout.getByRole('textbox', { name: 'Promo code (optional)', exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    const applied = reveal.getByText('Discount code applied', { exact: true });
    await expect(applied).toBeVisible();
    expect(
      await applied.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set([...range.getClientRects()].map((rect) => rect.y)).size;
      }),
    ).toBe(1);
    await expect(embed).toHaveCount(1);
    const track = await embed.getAttribute('src');
    expect(track).toBeTruthy();
    await embed.contentFrame().getByRole('button', { name: 'Play', exact: true }).click();
    await expect(embed).toHaveAttribute('src', track!);
    expect(paymentRequests).toEqual([]);
    expect(codes).toEqual(['BBR-T7X']);

    if (volume === 'vol-i') {
      const summary = page.locator('[data-checkout-order-summary]');
      await summary.getByText('Edit quantities', { exact: true }).click();
      await summary.getByRole('button', { name: `Increase quantity for ${line.title}`, exact: true }).click();
      await expect(reveal).toHaveCount(0);
      await expect(applyCode).toBeEnabled();
      await summary.getByRole('button', { name: `Decrease quantity for ${line.title}`, exact: true }).click();
      await expect(reveal).toBeVisible();
      await expect(embed).toHaveAttribute('src', track!);
      expect(paymentRequests).toEqual([]);
      expect(codes).toHaveLength(1);
    }

    const continuePayment = reveal.getByRole('button', { name: 'Continue to payment with Stripe' });
    await continuePayment.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect.poll(() => paymentRequests).toEqual([checkoutUrl]);
    expect(codes).toHaveLength(1);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(reveal).toBeVisible();
    await expect(embed).toHaveAttribute('src', track!);
    expect(codes).toHaveLength(1);
  });
}
