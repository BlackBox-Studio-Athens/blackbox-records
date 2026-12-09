import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import { beforeAll, expect, it, vi } from 'vitest';
import { requestPublication } from '../../../src/cms/publication-journal';
import {
  guardItemLifecycle,
  readItemPublicationWebsite,
  reconcileItemPublications,
} from '../../../src/cms/item-publication-recovery';
import { currentPublicationKey } from '../../../src/cms/published-storage';
import {
  publishCatalogItem,
  createStripeCatalogMetadata,
  createStripeCatalogRequestShapeFingerprint,
  verifyItemPublication,
  type StripeCatalogPrice,
} from '../../../src/application/commerce/catalog-sync';
import {
  createPrismaClient,
  D1CatalogOperationRepository,
  PrismaStoreItemOptionRepository,
  PrismaVariantStripeMappingRepository,
} from '../../../src/infrastructure/persistence/prisma';
import { parseStoreItemSlug, parseVariantId, parseStripePriceId } from '../../../src/domain/commerce';
import { createHttpApp } from '../../../src/interfaces/http/app';

beforeAll(async () => {
  await applyD1Migrations(env.TEST_CMS_DB, env.TEST_CMS_MIGRATIONS);
});

it('restricts verification POST to same-origin Staff requests with a valid operation ID', async () => {
  const operationId = crypto.randomUUID();
  const verify = vi.fn(async () => ({
    outcome: 'needs_review',
    reason: 'revision_conflict',
    difference: 'stripe_unreachable',
  }));
  const app = createHttpApp();
  const bindings = {
    ...env,
    LOCAL_OPERATOR_EMAIL: 'operator@example.com',
    CMS_RUNTIME: { getByName: () => ({ verifyItemPublication: verify }) } as never,
  };
  const request = (origin: string, operation: string, host = '127.0.0.1') =>
    app.request(
      `http://${host}/api/internal/variants/variant_parked/publication/verify`,
      {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-blackbox-request': '1' },
        body: JSON.stringify({ operationId: operation }),
      },
      bindings,
    );
  expect((await request('http://example.test', operationId, 'example.test')).status).toBe(401);
  expect((await request('http://localhost', operationId)).status).toBe(403);
  expect((await request('http://127.0.0.1', 'invalid')).status).toBe(400);
  expect(verify).not.toHaveBeenCalled();
  const response = await request('http://127.0.0.1', operationId);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(await response.json()).toEqual({
    outcome: 'needs_review',
    reason: 'revision_conflict',
    difference: 'stripe_unreachable',
  });
  expect(verify).toHaveBeenCalledExactlyOnceWith('variant_parked', operationId);
});

it.each(['none', 'product', 'content', 'request', 'complete', 'unpublish'] as const)(
  'publishes with unchanged Price and stock after %s acknowledgement loss',
  async (failure) => {
    const db = createPrismaClient(env);
    const journal = new D1CatalogOperationRepository(env.COMMERCE_DB);
    const item = {
      variantId: parseVariantId(`variant_publish_${failure}`),
      storeItemSlug: parseStoreItemSlug(`publish-${failure}`),
      sourceKind: 'release' as const,
      sourceId: `publish-${failure}`,
    };
    const metadata = createStripeCatalogMetadata('local', item);
    const projection = {
      name: 'Record',
      description: 'Saved copy',
      imageUrls: [],
      metadata: {},
      taxCode: 'txcd_99999999',
    };
    const desired = { ...projection, imageUrls: ['http://127.0.0.1:8787/media/published/' + 'a'.repeat(64)] };
    let current: StripeCatalogPrice = {
      active: true,
      amountMinor: 2400,
      currencyCode: 'EUR',
      customUnitAmount: null,
      lookupKey: null,
      taxBehavior: 'inclusive',
      metadata,
      priceKind: 'fixed',
      productActive: true,
      productDescription: projection.description,
      productId: `prod_publish_${failure}`,
      productImages: [],
      productMetadata: metadata,
      productName: projection.name,
      productTaxCode: projection.taxCode,
      priceId: parseStripePriceId(`price_publish_${failure}`),
    };
    const time = new Date();
    let lost = false;
    const interrupt = (step: string) => {
      if (step === failure && !lost) {
        lost = true;
        throw new Error('Lost response');
      }
    };
    let publicationState: 'pending' | 'live' | 'failed' = 'pending';
    const gateway = {
      retrieveDefaultPrice: vi.fn(async () => current),
      updateProductProjection: vi.fn(async () => {
        current = { ...current, productImages: desired.imageUrls };
        interrupt('product');
        return { productId: current.productId!, active: true, name: current.productName, metadata };
      }),
    };
    const cms = {
      checkRevision: vi.fn(async () => {}),
      approve: vi.fn(async () => ({
        projection: desired,
        sourceFingerprint: createStripeCatalogRequestShapeFingerprint('content'),
      })),
      publish: vi.fn(async () => {
        interrupt('content');
        return 'revision_published';
      }),
      publication: vi.fn(async (): Promise<'pending' | 'live' | 'failed'> => {
        interrupt('request');
        return publicationState;
      }),
    };
    const complete = journal.completeItemPublication.bind(journal);
    vi.spyOn(journal, 'completeItemPublication').mockImplementation(async (...args) => {
      const result = await complete(...args);
      interrupt('complete');
      return result;
    });
    const deps = {
      environment: 'local' as const,
      journal,
      catalog: new PrismaStoreItemOptionRepository(db),
      mappings: new PrismaVariantStripeMappingRepository(db),
      gateway,
      cms,
      now: () => time,
    };
    const command = { operationId: crypto.randomUUID(), expectedRevision: 1, cmsRevision: 'MTpjdXJyZW50' };
    try {
      await db.storeItemOption.create({
        data: {
          ...item,
          cmsSourceId: 'cms_' + failure,
          itemType: 'Vinyl 12-inch',
          priceKind: 'fixed',
          catalogAvailability: 'withheld',
          catalogRevision: 1,
          productProjection: projection,
        },
      });
      await db.variantStripeMapping.create({
        data: { variantId: item.variantId, stripePriceId: current.priceId, stripeProductId: current.productId },
      });
      await db.stock.create({ data: { variantId: item.variantId, quantity: 7, onlineQuantity: 5 } });
      const beforeStock = await db.stock.findUnique({ where: { variantId: item.variantId } });
      const beforeMapping = await db.variantStripeMapping.findUnique({ where: { variantId: item.variantId } });
      await expect(
        publishCatalogItem({ ...deps, environment: 'prd' }, item.variantId, 'operator@example.com', command),
      ).rejects.toThrow('Confirm');
      expect(await journal.find(command.operationId)).toBeNull();
      if (['product', 'content', 'request'].includes(failure)) {
        await expect(publishCatalogItem(deps, item.variantId, 'operator@example.com', command)).rejects.toThrow(
          'Lost response',
        );
        // No lease wait: a failed attempt frees its claim, so an immediate Retry resumes the work.
        expect(await journal.find(command.operationId)).toMatchObject({ claimToken: null, leaseUntil: null });
      }
      const pending = await publishCatalogItem(deps, item.variantId, 'operator@example.com', command);
      expect(pending).toMatchObject({ status: 'pending', publicationStatus: 'pending' });
      expect(await db.storeItemOption.findUnique({ where: { variantId: item.variantId } })).toMatchObject({
        catalogAvailability: 'withheld',
        catalogRevision: 1,
      });
      expect(await journal.find(command.operationId)).toMatchObject({
        claimToken: null,
        results: { stripePriceId: current.priceId },
      });
      await expect(
        journal.begin({
          id: 'another-command',
          kind: 'price_change',
          variantId: item.variantId,
          actorEmail: 'operator@example.com',
          expectedRevision: 1,
          inputFingerprint: createStripeCatalogRequestShapeFingerprint('other'),
        }),
      ).rejects.toThrow('conflicts');
      if (failure === 'unpublish') {
        await db.itemAvailability.create({ data: { variantId: item.variantId, status: 'available', canBuy: false } });
        await guardItemLifecycle(
          new Request('http://127.0.0.1:8787/_emdash/api/content/releases/cms_unpublish/unpublish', {
            method: 'POST',
            body: JSON.stringify({ _rev: 'current' }),
          }),
          env.COMMERCE_DB,
          async () => Response.json({ data: { _rev: 'current' } }),
        );
        await requestPublication(env.TEST_CMS_DB, {
          id: pending.publicationId!,
          environment: 'local',
          actorEmail: 'operator@example.com',
          requestedRevision: 'revision_published',
        });
        await env.TEST_CMS_DB.prepare(
          "UPDATE _blackbox_publications SET status = 'live', snapshot_sha256 = ? WHERE id = ?",
        )
          .bind('a'.repeat(64), pending.publicationId)
          .run();
        await reconcileItemPublications(env.COMMERCE_DB, env.TEST_CMS_DB, 'local');
        expect((await journal.find(command.operationId))?.status).toBe('needs_review');
        expect(await db.storeItemOption.findUnique({ where: { variantId: item.variantId } })).toMatchObject({
          catalogAvailability: 'withheld',
          catalogRevision: 2,
        });
        expect(await db.itemAvailability.findUnique({ where: { variantId: item.variantId } })).toMatchObject({
          canBuy: false,
        });
        expect(await db.stock.findUnique({ where: { variantId: item.variantId } })).toEqual(beforeStock);
        expect(await db.variantStripeMapping.findUnique({ where: { variantId: item.variantId } })).toEqual(
          beforeMapping,
        );
        return;
      }
      if (failure === 'none') {
        publicationState = 'failed';
        const failed = await publishCatalogItem(deps, item.variantId, 'operator@example.com', command);
        expect(failed).toMatchObject({
          status: 'pending',
          publicationId: pending.publicationId,
          publicationStatus: 'failed',
        });
        const retried = await publishCatalogItem(deps, item.variantId, 'operator@example.com', {
          ...command,
          retryPublication: true,
        });
        expect(retried.publicationId).not.toBe(pending.publicationId);
        await requestPublication(env.TEST_CMS_DB, {
          id: retried.publicationId!,
          environment: 'local',
          actorEmail: 'operator@example.com',
          requestedRevision: 'revision_published',
        });
        await reconcileItemPublications(env.COMMERCE_DB, env.TEST_CMS_DB, 'local');
        expect((await journal.find(command.operationId))?.status).toBe('pending');
        await env.TEST_CMS_DB.prepare(
          "UPDATE _blackbox_publications SET status = 'live', snapshot_sha256 = ? WHERE id = ?",
        )
          .bind('a'.repeat(64), retried.publicationId)
          .run();
        await reconcileItemPublications(env.COMMERCE_DB, env.TEST_CMS_DB, 'uat');
        expect((await journal.find(command.operationId))?.status).toBe('pending');
        await reconcileItemPublications(env.COMMERCE_DB, env.TEST_CMS_DB, 'local');
        expect((await journal.find(command.operationId))?.status).toBe('completed');
      }
      publicationState = 'live';
      if (failure === 'complete')
        await expect(publishCatalogItem(deps, item.variantId, 'operator@example.com', command)).rejects.toThrow(
          'Lost response',
        );
      const result = await publishCatalogItem(deps, item.variantId, 'operator@example.com', command);
      expect(result.status).toBe('completed');
      expect(gateway.updateProductProjection).toHaveBeenCalledTimes(1);
      expect(cms.approve).toHaveBeenCalledTimes(1);
      expect(await db.storeItemOption.findUnique({ where: { variantId: item.variantId } })).toMatchObject({
        catalogAvailability: 'published',
        catalogRevision: 2,
        productProjection: desired,
      });
      expect(await db.stock.findUnique({ where: { variantId: item.variantId } })).toEqual(beforeStock);
      expect(await db.variantStripeMapping.findUnique({ where: { variantId: item.variantId } })).toEqual(beforeMapping);
      expect(current.amountMinor).toBe(2400);
      expect(await db.itemAvailability.findUnique({ where: { variantId: item.variantId } })).toMatchObject({
        canBuy: true,
      });
      expect(await db.stockChange.count({ where: { variantId: item.variantId } })).toBe(0);
    } finally {
      await db.$disconnect();
    }
  },
);

it.each([
  'verified',
  'website_not_live',
  'revision_differs',
  'receipt_differs',
  'catalog_withheld',
  'catalog_differs',
  'stripe_differs',
  'stripe_unreachable',
  'operation_changed',
  'scheduled',
  'supersede',
] as const)('resolves parked item publication: %s', async (scenario) => {
  const db = createPrismaClient(env);
  const journal = new D1CatalogOperationRepository(env.COMMERCE_DB);
  const variantId = parseVariantId(`variant_parked_${scenario}`);
  const slug = `parked-${scenario.replaceAll('_', '-')}`;
  const item = { variantId, storeItemSlug: parseStoreItemSlug(slug), sourceKind: 'distro' as const, sourceId: slug };
  const cmsSourceId = `cms_${scenario}`;
  const actorEmail = 'operator@example.com';
  const publicationId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const publishedRevisionId = 'revision_published';
  const stripePriceId = parseStripePriceId(`price_parked_${scenario}`);
  const stripeProductId = `prod_parked_${scenario}`;
  const projection = {
    name: 'Record',
    description: 'Public copy',
    imageUrls: [],
    metadata: {},
    taxCode: 'txcd_99999999',
  };
  const fingerprint = createStripeCatalogRequestShapeFingerprint('parked');
  const metadata = createStripeCatalogMetadata('local', item);
  const current: StripeCatalogPrice = {
    active: scenario !== 'stripe_differs',
    amountMinor: 2400,
    currencyCode: 'EUR',
    customUnitAmount: null,
    lookupKey: null,
    taxBehavior: 'inclusive',
    metadata,
    priceKind: 'fixed',
    productActive: true,
    productDescription: projection.description,
    productId: stripeProductId,
    productImages: [],
    productMetadata: metadata,
    productName: projection.name,
    productTaxCode: projection.taxCode,
    priceId: stripePriceId,
  };
  const gateway = {
    retrieveDefaultPrice: vi.fn(async () => {
      if (scenario === 'stripe_unreachable') throw new Error('Stripe unavailable');
      if (scenario === 'operation_changed')
        await db.storeItemOption.update({ where: { variantId }, data: { catalogRevision: 3 } });
      return current;
    }),
    updateProductProjection: vi.fn(),
  };
  const cms = {
    checkRevision: vi.fn(async () => {}),
    approve: vi.fn(async () => ({ projection, sourceFingerprint: fingerprint })),
    publish: vi.fn(async () => publishedRevisionId),
    publication: vi.fn(async () => 'live' as const),
  };
  const deps = {
    environment: 'local' as const,
    journal,
    catalog: new PrismaStoreItemOptionRepository(db),
    mappings: new PrismaVariantStripeMappingRepository(db),
    gateway,
    cms,
    readWebsite: (
      record: Parameters<typeof readItemPublicationWebsite>[3],
      proof: Parameters<typeof readItemPublicationWebsite>[4],
    ) => readItemPublicationWebsite(env.TEST_CMS_DB, env.TEST_SNAPSHOTS, 'local', record, proof),
  };
  const verify = (variant: string, operation: string) => verifyItemPublication(deps, variant, operation);
  const pointer = currentPublicationKey('local');
  try {
    const snapshot = JSON.stringify({
      schemaVersion: 1,
      environment: 'local',
      records: [
        {
          collection: 'distro',
          id: cmsSourceId,
          slug,
          revisionId: scenario === 'revision_differs' ? 'different_revision' : publishedRevisionId,
          data: {
            title: projection.name,
            artist_or_label: 'Test band',
            format: 'Vinyl',
            group: 'Vinyl 12-inch',
            image: { id: 'cover' },
            image_alt: 'Cover',
            summary: projection.description,
            order: 1,
          },
        },
      ],
      media: [
        {
          id: 'cover',
          sha256: 'a'.repeat(64),
          filename: 'cover.webp',
          mimeType: 'image/webp',
          size: 12,
          width: 100,
          height: 100,
        },
      ],
    });
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshot));
    const snapshotSha256 = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    await env.TEST_SNAPSHOTS.put(`snapshots/local/manifest/${snapshotSha256}`, snapshot, { sha256: hash });
    await env.TEST_SNAPSHOTS.put(
      pointer,
      JSON.stringify({
        id: publicationId,
        snapshotSha256,
        generation: 1,
      }),
    );
    await requestPublication(env.TEST_CMS_DB, {
      id: publicationId,
      environment: 'local',
      requestedRevision: publishedRevisionId,
      actorEmail: scenario === 'receipt_differs' ? 'another@example.com' : actorEmail,
    });
    if (scenario !== 'website_not_live')
      await env.TEST_CMS_DB.prepare(
        "UPDATE _blackbox_publications SET status = 'live', snapshot_sha256 = ? WHERE id = ?",
      )
        .bind(snapshotSha256, publicationId)
        .run();
    await db.storeItemOption.create({
      data: {
        ...item,
        cmsSourceId,
        itemType: 'Vinyl 12-inch',
        priceKind: 'fixed',
        catalogAvailability: scenario === 'catalog_withheld' ? 'withheld' : 'published',
        catalogRevision: 2,
        productProjection: scenario === 'catalog_differs' ? { ...projection, name: 'Different title' } : projection,
      },
    });
    await db.variantStripeMapping.create({ data: { variantId, stripePriceId, stripeProductId } });
    await db.itemAvailability.create({ data: { variantId, status: 'available', canBuy: false } });
    await db.stock.create({ data: { variantId, quantity: 7, onlineQuantity: 5 } });
    await env.COMMERCE_DB.prepare(
      `INSERT INTO CatalogOperation
      (id, kind, inputFingerprint, actorEmail, variantId, expectedRevision, step, status, safeReason, results)
      VALUES (?, 'item_publish', ?, ?, ?, 1, 'publication_requested', 'needs_review', ?, ?)`,
    )
      .bind(
        operationId,
        fingerprint,
        actorEmail,
        variantId,
        scenario === 'supersede' ? 'identity_conflict' : 'revision_conflict',
        JSON.stringify({
          cmsSourceId,
          publishedRevisionId,
          publicationId,
          productProjection: projection,
          stripeProductId,
          stripePriceId,
        }),
      )
      .run();
    const retained = await journal.find(operationId);
    if (scenario === 'supersede') {
      const request = { operationId: crypto.randomUUID(), expectedRevision: 2, cmsRevision: 'current' };
      await expect(publishCatalogItem(deps, variantId, actorEmail, request)).rejects.toThrow('unresolved operation');
      await reconcileItemPublications(env.COMMERCE_DB, env.TEST_CMS_DB, 'local', verify);
      expect(await journal.find(operationId)).toEqual(retained);
      expect(cms.publish).not.toHaveBeenCalled();
      const superseding = { ...request, supersede: { operationId } };
      vi.spyOn(journal, 'claim').mockResolvedValueOnce(null);
      await expect(publishCatalogItem(deps, variantId, actorEmail, superseding)).resolves.toMatchObject({
        status: 'pending',
      });
      const beforeRead = await journal.find(request.operationId);
      const fetchSource = vi.fn(async () =>
        Response.json({
          data: {
            _rev: request.cmsRevision,
            item: {
              id: cmsSourceId,
              slug,
              status: 'published',
              liveRevisionId: publishedRevisionId,
              data: { title: projection.name },
            },
          },
        }),
      );
      const response = await createHttpApp().request(
        `http://127.0.0.1/api/internal/variants/${variantId}/publication`,
        {},
        {
          ...env,
          LOCAL_OPERATOR_EMAIL: actorEmail,
          CMS_RUNTIME: { getByName: () => ({ fetch: fetchSource }) } as never,
        },
      );
      expect(response.status).toBe(200);
      const detail = (await response.json()) as { pending: unknown };
      expect(detail.pending).toMatchObject(superseding);
      expect(await journal.find(request.operationId)).toEqual(beforeRead);
      expect(fetchSource.mock.calls).toHaveLength(1);
      await expect(publishCatalogItem(deps, variantId, actorEmail, detail.pending)).resolves.toMatchObject({
        status: 'completed',
      });
      await expect(publishCatalogItem(deps, variantId, actorEmail, superseding)).resolves.toMatchObject({
        status: 'completed',
      });
      expect(cms.publish).toHaveBeenCalledTimes(1);
      expect(await journal.find(operationId)).toMatchObject({
        status: 'completed',
        safeReason: 'identity_conflict',
        results: {
          outcome: 'superseded',
          publicationId,
          safeReason: 'identity_conflict',
          supersededStep: 'publication_requested',
          supersededByOperationId: request.operationId,
        },
      });
      expect(await journal.find(request.operationId)).toMatchObject({
        results: { supersedesOperationId: operationId },
      });
      expect(await db.storeItemOption.findUnique({ where: { variantId } })).toMatchObject({ catalogRevision: 3 });
      return;
    }

    const before = await db.storeItemOption.findUnique({ where: { variantId } });
    const beforeAvailability = await db.itemAvailability.findUnique({ where: { variantId } });
    const beforeStock = await db.stock.findUnique({ where: { variantId } });
    const beforeMapping = await db.variantStripeMapping.findUnique({ where: { variantId } });
    if (scenario === 'verified' || scenario === 'scheduled') {
      if (scenario === 'scheduled') await reconcileItemPublications(env.COMMERCE_DB, env.TEST_CMS_DB, 'local', verify);
      else await expect(verify(variantId, operationId)).resolves.toEqual({ outcome: 'verified' });
      await expect(verify(variantId, operationId)).resolves.toEqual({ outcome: 'verified' });
      expect(gateway.retrieveDefaultPrice).toHaveBeenCalledTimes(1);
      expect(await journal.find(operationId)).toMatchObject({
        status: 'completed',
        safeReason: 'revision_conflict',
        results: {
          outcome: 'verified',
          safeReason: 'revision_conflict',
          resolvedAt: expect.any(String),
          publicationId,
          snapshotSha256,
          stripeProductId,
          stripePriceId,
        },
      });
      expect(await journal.findUnresolved(variantId)).toBeNull();
    } else {
      const difference = scenario === 'receipt_differs' ? 'revision_differs' : scenario;
      await expect(verify(variantId, operationId)).resolves.toEqual({
        outcome: 'needs_review',
        reason: 'revision_conflict',
        difference,
      });
      expect(await journal.find(operationId)).toEqual(retained);
    }
    if (scenario !== 'operation_changed')
      expect(await db.storeItemOption.findUnique({ where: { variantId } })).toEqual(before);
    expect(await db.itemAvailability.findUnique({ where: { variantId } })).toEqual(beforeAvailability);
    expect(await db.stock.findUnique({ where: { variantId } })).toEqual(beforeStock);
    expect(await db.variantStripeMapping.findUnique({ where: { variantId } })).toEqual(beforeMapping);
    expect(cms.publish).not.toHaveBeenCalled();
    expect(gateway.updateProductProjection).not.toHaveBeenCalled();
  } finally {
    await env.TEST_SNAPSHOTS.delete(pointer);
    await env.COMMERCE_DB.prepare('DELETE FROM CatalogOperation WHERE id = ?').bind(operationId).run();
    await db.$disconnect();
  }
});
