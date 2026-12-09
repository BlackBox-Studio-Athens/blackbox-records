import type { InternalApiComponents, InternalApiOperations } from '@blackbox/api-client/internal';
import type { parsePublicationDetail } from './item-publication-schema';
import { extractSafeProblemDetail } from './problem-details';
import { takeEarlyRead } from '../early-reads';

export type InternalVariantSummary = InternalApiComponents['schemas']['InternalVariantSummary'];
export type InventoryRow = InternalApiComponents['schemas']['InventoryPage']['items'][number];
export type InternalStockDetail = InternalApiComponents['schemas']['InternalStockDetail'];
export type InternalStockHistoryResponse = InternalApiComponents['schemas']['InternalStockHistoryResponse'];
export type InternalStockChangeBody = InternalApiComponents['schemas']['InternalStockChangeBody'];
export type InternalStockCountBody = InternalApiComponents['schemas']['InternalStockCountBody'];
export type SetZeroStockStateBody = NonNullable<
  InternalApiOperations['setZeroStockState']['requestBody']
>['content']['application/json'];
export type SetShowLowStockBody = NonNullable<
  InternalApiOperations['setShowLowStock']['requestBody']
>['content']['application/json'];
export type SetStockPreorderBody = NonNullable<
  InternalApiOperations['setStockPreorder']['requestBody']
>['content']['application/json'];
export type RecordedStockChangeResponse = InternalApiComponents['schemas']['RecordedStockChangeResponse'];
export type RecordedStockCountResponse = InternalApiComponents['schemas']['RecordedStockCountResponse'];
export type CatalogPriceDetail = InternalApiComponents['schemas']['CatalogPriceDetail'];
export type CatalogSellingDetail = InternalApiComponents['schemas']['CatalogSellingDetail'];
export type CatalogPriceInitializeCommand =
  InternalApiOperations['initializeCatalogPrice']['requestBody']['content']['application/json'];
export type CatalogItemPublishDetail = ReturnType<typeof parsePublicationDetail>;
export type CatalogItemPublishCommand =
  InternalApiOperations['publishCatalogItem']['requestBody']['content']['application/json'];
export type CatalogItemPublicationVerifyResult = InternalApiComponents['schemas']['CatalogItemPublicationVerifyResult'];
export type CatalogSetupCommand =
  InternalApiOperations['setupCatalogItem']['requestBody']['content']['application/json'];
export type CatalogPriceCommand = Pick<CatalogPriceDetail, 'expectedRevision' | 'price'> & {
  operationId: string;
  confirmLivePriceChange: boolean;
};
type FetchLike = typeof fetch;

interface CreateInternalStockApiOptions {
  backendBaseUrl?: string;
  fetcher?: FetchLike;
}

export class InternalStockApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'InternalStockApiError';
    this.status = status;
  }
}

export function getInternalStockApiBaseUrl(configuredValue = import.meta.env.PUBLIC_BACKEND_BASE_URL): string {
  return configuredValue?.trim().replace(/\/+$/, '') ?? '';
}

export function buildInternalStockApiUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | undefined>,
): string {
  const queryString = new URLSearchParams();

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') {
      queryString.set(key, String(value));
    }
  }

  const suffix = queryString.size > 0 ? `?${queryString.toString()}` : '';

  return `${baseUrl}${path}${suffix}`;
}

export function createInternalStockApi({ backendBaseUrl = '', fetcher = fetch }: CreateInternalStockApiOptions = {}) {
  async function fetchJson<TResponse>(
    path: string,
    init?: RequestInit,
    query?: Record<string, string | number | undefined>,
  ): Promise<TResponse> {
    const url = buildInternalStockApiUrl(backendBaseUrl, path, query);
    // A full page load may have started this screen read already.
    const early = !init ? takeEarlyRead(url) : undefined;
    const response = early
      ? await early
      : await fetcher(url, {
          credentials: 'same-origin',
          ...init,
          cache: 'no-store',
          headers: {
            ...(init?.body ? { 'content-type': 'application/json' } : {}),
            ...init?.headers,
          },
        });

    if (!response.ok) {
      const body = await readErrorBody(response);
      throw new InternalStockApiError(
        response.status,
        extractSafeProblemDetail(body, `Internal stock API request failed with ${response.status}.`),
      );
    }

    return response.json() as Promise<TResponse>;
  }

  return {
    readInventory(
      query: {
        q?: string;
        area?: string;
        format?: string | undefined;
        cursor?: string | undefined;
        before?: string | undefined;
        limit?: number;
      } = {},
    ) {
      return fetchJson<InternalApiComponents['schemas']['InventoryPage']>('/api/internal/inventory', undefined, query);
    },
    async readPublication(variantId: string): Promise<CatalogItemPublishDetail> {
      const body = await fetchJson<unknown>(`/api/internal/variants/${encodeURIComponent(variantId)}/publication`);
      return (await import('./item-publication-schema')).parsePublicationDetail(body);
    },
    /** Parses a shop state another read already returned, such as the record page's combined read. */
    async parsePublication(body: unknown): Promise<CatalogItemPublishDetail> {
      return (await import('./item-publication-schema')).parsePublicationDetail(body);
    },
    publishItem(variantId: string, body: CatalogItemPublishCommand) {
      return fetchJson<InternalApiComponents['schemas']['CatalogItemPublishResult']>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/publication`,
        {
          method: 'POST',
          body: JSON.stringify(body),
          headers: { 'X-Blackbox-Request': '1' },
        },
      );
    },
    /** Compares a stopped shop update with the website, shop and Stripe; closes it only when all match. */
    verifyPublication(variantId: string, operationId: string) {
      return fetchJson<CatalogItemPublicationVerifyResult>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/publication/verify`,
        { method: 'POST', body: JSON.stringify({ operationId }), headers: { 'X-Blackbox-Request': '1' } },
      );
    },
    setupItem(body: CatalogSetupCommand) {
      return fetchJson<InternalApiComponents['schemas']['CatalogItemSetupResult']>('/api/internal/items/setup', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'X-Blackbox-Request': '1' },
      });
    },
    readPrice(variantId: string) {
      return fetchJson<CatalogPriceDetail>(`/api/internal/variants/${encodeURIComponent(variantId)}/price`);
    },
    readSelling(variantId: string) {
      return fetchJson<CatalogSellingDetail>(`/api/internal/variants/${encodeURIComponent(variantId)}/selling`);
    },
    initializePrice(variantId: string, body: CatalogPriceInitializeCommand) {
      return fetchJson<InternalApiComponents['schemas']['CatalogPriceChangeResult']>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/price/initialize`,
        { method: 'POST', body: JSON.stringify(body), headers: { 'X-Blackbox-Request': '1' } },
      );
    },
    changePrice(variantId: string, body: CatalogPriceCommand) {
      return fetchJson<InternalApiComponents['schemas']['CatalogPriceChangeResult']>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/price`,
        { method: 'POST', body: JSON.stringify(body), headers: { 'X-Blackbox-Request': '1' } },
      );
    },
    readStock(variantId: string) {
      return fetchJson<InternalStockDetail>(`/api/internal/variants/${encodeURIComponent(variantId)}/stock`);
    },
    setZeroStockState(variantId: string, body: SetZeroStockStateBody) {
      return fetchJson<InternalStockDetail>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/stock/zero-stock-state`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );
    },
    setShowLowStock(variantId: string, body: SetShowLowStockBody) {
      return fetchJson<InternalStockDetail>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/stock/low-stock-notice`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );
    },
    setStockPreorder(variantId: string, body: SetStockPreorderBody) {
      return fetchJson<InternalStockDetail>(`/api/internal/variants/${encodeURIComponent(variantId)}/stock/preorder`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    readStockHistory(variantId: string, limit = 25) {
      return fetchJson<InternalStockHistoryResponse>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/stock/history`,
        undefined,
        { limit },
      );
    },
    recordStockChange(variantId: string, body: InternalStockChangeBody, idempotencyKey?: string) {
      return fetchJson<RecordedStockChangeResponse>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/stock/changes`,
        {
          body: JSON.stringify(body),
          method: 'POST',
          ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
        },
      );
    },
    recordStockCount(variantId: string, body: InternalStockCountBody, idempotencyKey?: string) {
      return fetchJson<RecordedStockCountResponse>(
        `/api/internal/variants/${encodeURIComponent(variantId)}/stock/counts`,
        {
          body: JSON.stringify(body),
          method: 'POST',
          ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
        },
      );
    },
    searchVariants(query = '', limit = 25) {
      return fetchJson<InternalVariantSummary[]>('/api/internal/variants', undefined, { limit, q: query });
    },
  };
}

export async function readErrorBody(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
