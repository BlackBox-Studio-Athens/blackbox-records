import { z } from 'zod';
import { parseVariantId } from '../../../domain/commerce';
import {
  catalogOperationSafeReasonSchema,
  type CatalogOperation,
  type CatalogOperationRepository,
  type RuntimeCatalogRecord,
  type RuntimeCatalogRepository,
  type StoreItemOptionRepository,
  type VariantStripeMappingRepository,
} from '../../../domain/commerce/repositories/spi';
import { createStripeCatalogRequestShapeFingerprint } from './catalog-identifiers';
import { verifyCatalogPrice } from './change-catalog-price';
import { matchesCatalogProductProjection } from './publish-catalog-item';
import { readRuntimeCatalogPresentation } from './runtime-catalog-product-projections';
import { CatalogPriceConflictError, type StripeCatalogEnvironment, type StripeCatalogGateway } from './types';

export const itemPublicationVerificationSchema = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('verified') }),
  z.strictObject({
    outcome: z.literal('needs_review'),
    reason: catalogOperationSafeReasonSchema.nullable(),
    difference: z.enum([
      'website_not_live',
      'revision_differs',
      'catalog_withheld',
      'catalog_differs',
      'stripe_differs',
      'stripe_unreachable',
      'operation_changed',
    ]),
  }),
]);
export type ItemPublicationVerification = z.infer<typeof itemPublicationVerificationSchema>;
type Difference = Extract<ItemPublicationVerification, { outcome: 'needs_review' }>['difference'];

type Dependencies = {
  environment: StripeCatalogEnvironment;
  journal: Pick<CatalogOperationRepository, 'find'> & {
    closeVerifiedItemPublication(
      operation: CatalogOperation,
      record: RuntimeCatalogRecord,
      snapshotSha256: string,
    ): Promise<boolean>;
  };
  catalog: StoreItemOptionRepository & RuntimeCatalogRepository;
  mappings: VariantStripeMappingRepository;
  gateway: Pick<StripeCatalogGateway, 'retrieveDefaultPrice'>;
  readWebsite(
    record: RuntimeCatalogRecord,
    proof: { publicationId: string; publishedRevisionId: string; actorEmail: string },
  ): Promise<{ snapshotSha256: string } | { difference: 'website_not_live' | 'revision_differs' }>;
};

export async function verifyItemPublication(
  deps: Dependencies,
  variant: string,
  operationId: string,
): Promise<ItemPublicationVerification> {
  const variantId = parseVariantId(variant);
  const retained = await deps.journal.find(operationId);
  const operation = retained?.kind === 'item_publish' && retained.variantId === variantId ? retained : null;
  const reason = catalogOperationSafeReasonSchema.safeParse(operation?.safeReason).data ?? null;
  const differs = (difference: Difference): ItemPublicationVerification => ({
    outcome: 'needs_review',
    reason,
    difference,
  });
  if (operation?.status === 'completed' && operation.results.outcome === 'verified') return { outcome: 'verified' };
  if (operation?.status !== 'needs_review') return differs('operation_changed');
  const { publicationId, publishedRevisionId, cmsSourceId, productProjection, stripeProductId, stripePriceId } =
    operation.results;
  if (!publicationId || !publishedRevisionId) return differs('website_not_live');

  const item = await deps.catalog.findByVariantId(variantId);
  const record = item && (await deps.catalog.findByStoreItem(item));
  if (!record || !record.cmsSourceId || record.cmsSourceId !== cmsSourceId) return differs('catalog_differs');
  const website = await deps.readWebsite(record, {
    publicationId,
    publishedRevisionId,
    actorEmail: operation.actorEmail,
  });
  if ('difference' in website) return differs(website.difference);
  if (record.catalogAvailability !== 'published') return differs('catalog_withheld');
  const desired = readRuntimeCatalogPresentation({ ...record, productProjection }, deps.environment);
  const currentProjection = readRuntimeCatalogPresentation(record, deps.environment);
  if (
    record.catalogRevision < operation.expectedRevision ||
    record.catalogRevision > operation.expectedRevision + 1 ||
    !desired ||
    !currentProjection ||
    createStripeCatalogRequestShapeFingerprint(currentProjection) !==
      createStripeCatalogRequestShapeFingerprint(desired)
  )
    return differs('catalog_differs');

  const mapping = await deps.mappings.findByVariantId(variantId);
  if (!mapping || mapping.stripeProductId !== stripeProductId || mapping.stripePriceId !== stripePriceId)
    return differs('stripe_differs');
  try {
    const { current, price } = await verifyCatalogPrice(deps, record, record, mapping);
    if (price.kind !== record.priceKind || !matchesCatalogProductProjection(current, desired))
      return differs('stripe_differs');
  } catch (error) {
    return differs(error instanceof CatalogPriceConflictError ? 'stripe_differs' : 'stripe_unreachable');
  }

  return (await deps.journal.closeVerifiedItemPublication(operation, record, website.snapshotSha256))
    ? { outcome: 'verified' }
    : differs('operation_changed');
}
