import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { StaffHttpError, type StaffClient } from './access';
import { OpsError, type ItemPublish, type PriceSet, type VariantId } from './arguments';
import {
  cmsIdSchema,
  inventoryPageSchema,
  priceDetailSchema,
  priceResultSchema,
  sellingSchema,
  stockDetailSchema,
  stockHistorySchema,
} from './staff-contracts';
import {
  editorialResult,
  publishItem,
  readItemPublication,
  readResult,
  requirePublishableItem,
  variantPath,
} from './staff-operations';

type Report = (message: string) => void;

async function readStock(client: StaffClient, variant: VariantId) {
  return readResult(
    stockDetailSchema.extend({ variantId: z.literal(variant) }),
    await client.request(`${variantPath(variant)}/stock`),
    'Stock lookup',
  );
}

export async function findItems(client: StaffClient, query: string) {
  const page = readResult(
    inventoryPageSchema,
    await client.request('/api/internal/inventory', { searchParams: new URLSearchParams({ q: query, limit: '25' }) }),
    'Inventory lookup',
  );
  return {
    items: page.items.map((row) => ({
      variantId: row.variantId,
      title: row.displayName ?? row.storeItemSlug,
      format: row.itemType ?? null,
      quantity: row.quantity ?? null,
      onlineQuantity: row.onlineQuantity ?? null,
      availability: row.availabilityState,
      websiteListing: row.websiteListing,
      cmsSourceId: row.cmsSourceId,
    })),
    more: !!page.nextCursor,
  };
}

async function ifReconciled<T>(lookup: Promise<T>) {
  try {
    return await lookup;
  } catch (error) {
    if (error instanceof StaffHttpError && error.status === 409) return null;
    throw error;
  }
}

export async function showItem(client: StaffClient, variant: VariantId) {
  const path = variantPath(variant);
  const [detail, history, price, publication] = await Promise.all([
    readStock(client, variant),
    client.request(`${path}/stock/history`, { searchParams: new URLSearchParams({ limit: '25' }) }).then((value) =>
      readResult(
        stockHistorySchema
          .extend({ variantId: z.literal(variant) })
          .refine(({ entries }) => entries.every((entry) => entry.variantId === variant)),
        value,
        'Stock history',
      ),
    ),
    ifReconciled(
      client
        .request(`${path}/price`)
        .then((value) =>
          readResult(priceDetailSchema.extend({ variantId: z.literal(variant) }), value, 'Price lookup'),
        ),
    ),
    ifReconciled(readItemPublication(client, variant)),
  ]);
  return {
    variantId: variant,
    title: detail.displayName ?? detail.storeItemSlug,
    sourceKind: detail.sourceKind,
    sourceId: detail.sourceId,
    cmsSourceId: publication?.cmsSourceId ?? null,
    stock: detail.stock,
    availableOnlineQuantity: detail.availableOnlineQuantity ?? null,
    heldQuantity: detail.heldQuantity ?? null,
    owedQuantity: detail.owedQuantity,
    price: price?.price ?? null,
    priceStatus: price ? 'current' : 'setup_or_reconciliation_required',
    publication: publication
      ? {
          availability: publication.availability,
          operationStatus: publication.operationStatus ?? null,
          operationId: publication.pending?.operationId ?? null,
          websiteStatus: publication.publicationStatus,
        }
      : { availability: 'setup_or_reconciliation_required' },
    stockHistory: history.entries.map(({ variantId: _variantId, id: _id, ...entry }) => entry),
  };
}

export async function endPreorder(client: StaffClient, variant: VariantId, report: Report) {
  const current = await readStock(client, variant);
  if (!current.stock.preorder) {
    report(`Pre-order is already closed for ${variant}.`);
    return true;
  }
  const { stock } = readResult(
    stockDetailSchema.extend({ variantId: z.literal(variant) }),
    await client.request(`${variantPath(variant)}/stock/preorder`, {
      method: 'PATCH',
      body: { expectedRevision: current.stock.revision, shipEstimate: null },
    }),
    'End pre-order',
  );
  if (stock.preorder)
    throw new OpsError('Staff did not confirm pre-order closure. Read current stock before counting.');
  report(`Pre-order closed for ${variant} at stock revision ${stock.revision}. Use stock set to count copies.`);
  return true;
}

export async function putItemOnSale(client: StaffClient, command: ItemPublish, operationId: string, report: Report) {
  const { variant } = command;
  const { publication: detail } = await readPricedItem(client, variant);
  if (command.clearComingSoon) {
    const current = await readStock(client, variant);
    if (current.stock.preorder?.open || !current.availableOnlineQuantity) {
      throw new OpsError('Ending Coming Soon requires a closed pre-order and copies available to buy online.');
    }
    if (current.stock.zeroStockState === 'coming_soon') {
      const { stock } = readResult(
        stockDetailSchema.extend({ variantId: z.literal(variant) }),
        await client.request(`${variantPath(variant)}/stock/zero-stock-state`, {
          method: 'PATCH',
          body: { expectedRevision: current.stock.revision, zeroStockState: 'sold_out', expectedMonth: null },
        }),
        'Zero-stock state update',
      );
      if (stock.zeroStockState !== 'sold_out' || stock.expectedMonth !== null) {
        throw new OpsError('Staff did not confirm the zero-stock state update.');
      }
      report(`Zero-stock state saved as Sold Out at stock revision ${stock.revision}.`);
    }
  }
  return publishItem(client, variant, report, { detail, operationId });
}

export async function readPricedItem(client: StaffClient, variant: VariantId) {
  const selling = readResult(sellingSchema, await client.request(`${variantPath(variant)}/selling`), 'Selling lookup');
  if (selling.state === 'blocked') {
    const operation = selling.operationId ? ` operationId ${selling.operationId}.` : '.';
    throw new OpsError(`Selling is blocked${operation} Check the item in Staff.`);
  }
  if (selling.state !== 'ready') throw new OpsError('This command requires an existing price.');
  const publication = await readItemPublication(client, variant);
  requirePublishableItem(publication);
  if (selling.detail.variantId !== variant || selling.detail.expectedRevision !== publication.expectedRevision) {
    throw new OpsError('The item changed while reading its price. Read it again before applying.');
  }
  return { previousPrice: selling.detail.price, publication };
}

export async function setPrice(
  client: StaffClient,
  command: PriceSet,
  reviewed: Awaited<ReturnType<typeof readPricedItem>>,
  operationId: string,
  report: Report,
) {
  const { variant, price } = command;
  const { publication, previousPrice } = reviewed;
  const alreadySet = previousPrice.kind === 'fixed' && previousPrice.amountMinor === price;
  const publish = publication.availability === 'published';
  if (publish) {
    // The item publication route acts on saved content too. Price changes must not publish a private draft.
    const { item } = editorialResult(
      z.strictObject({
        _rev: z.literal(publication.cmsRevision),
        item: z.object({
          id: z.literal(publication.cmsSourceId),
          liveRevisionId: cmsIdSchema,
          draftRevisionId: cmsIdSchema.nullish(),
        }),
      }),
      await client.request(`/_emdash/api/content/${publication.collection}/${publication.cmsSourceId}`),
      'Price publication source',
    );
    if (item.draftRevisionId && item.draftRevisionId !== item.liveRevisionId) {
      throw new OpsError('Resolve the unpublished item draft in Staff before changing and publishing its price.');
    }
  }
  if (!alreadySet) {
    const result = readResult(
      priceResultSchema.extend({ operationId: z.literal(operationId), variantId: z.literal(variant) }),
      await client.request(`${variantPath(variant)}/price`, {
        body: {
          operationId,
          expectedRevision: publication.expectedRevision,
          price: { kind: 'fixed', currencyCode: 'EUR', amountMinor: price },
          confirmLivePriceChange: true,
        },
      }),
      'Price change',
    );
    report(`Price operationId ${operationId} status ${result.status} for ${variant}.`);
    if (result.status !== 'completed') return false;
  } else {
    report(`The fixed price for ${variant} is already EUR ${(price / 100).toFixed(2)}.`);
  }
  if (!publish) return true;

  const current = await readItemPublication(client, variant);
  if (
    current.expectedRevision !== publication.expectedRevision + (alreadySet ? 0 : 1) ||
    current.cmsRevision !== publication.cmsRevision ||
    current.cmsSourceId !== publication.cmsSourceId ||
    current.collection !== publication.collection ||
    current.availability !== publication.availability
  ) {
    throw new OpsError('The item changed after the price step. Review it before publishing.');
  }
  return publishItem(client, variant, report, { detail: current, operationId: randomUUID() });
}
