import { createRoute, z } from '@hono/zod-openapi';
import {
  catalogItemPublishSchema,
  publishCatalogItem,
  CatalogPriceConflictError,
} from '../../../application/commerce/catalog-sync';
import { CatalogOperationConflictError } from '../../../domain/commerce/repositories/spi';
import { parseVariantId } from '../../../domain/commerce';
import { productEnvironmentProfileFromBindings, type AppOpenApi } from '../../../platform/env';
import {
  createPrismaClient,
  D1CatalogOperationRepository,
  PrismaStoreItemOptionRepository,
  PrismaVariantStripeMappingRepository,
} from '../../../infrastructure/persistence/prisma';
import { createStripeCatalogGateway } from '../../../infrastructure/stripe';
import {
  addHypermedia,
  apiAction,
  apiLink,
  apiPath,
  hypermediaMetadataShape,
  jsonError,
  jsonNoStore,
  operatorAccessErrorResponses,
  problemContent,
} from '../../../platform/interfaces/http/responses';
import { CmsPublicationRequestError, createCmsItemPublicationGateway } from './cms-item-publication-gateway';
import { normalizeUnknownError, requestLogger } from '../../../platform/observability';

const resultSchema = z
  .object({
    operationId: z.string(),
    variantId: z.string(),
    status: z.enum(['pending', 'completed', 'needs_review']),
    publicationId: z.uuid().optional(),
    publicationStatus: z.enum(['pending', 'live', 'failed']).optional(),
    ...hypermediaMetadataShape,
  })
  .strict()
  .openapi('CatalogItemPublishResult');
const detailBase = z
  .object({
    expectedRevision: z.number().int().positive(),
    cmsRevision: z.string(),
    requiresLiveConfirmation: z.boolean(),
    title: z.string(),
    collection: z.enum(['releases', 'distro']),
    cmsSourceId: z.string(),
    availability: z.enum(['published', 'withheld', 'retired']),
    pending: catalogItemPublishSchema.nullable(),
    operationStatus: z.enum(['pending', 'completed', 'needs_review']).nullable().optional(),
    ...hypermediaMetadataShape,
  })
  .strict();
const publicationTime = z.int().nonnegative();
const detailSchema = z
  .discriminatedUnion('publicationStatus', [
    detailBase.extend({ publicationStatus: z.null(), startedAt: publicationTime.nullable() }),
    detailBase.extend({ publicationStatus: z.enum(['pending', 'live']), startedAt: publicationTime }),
    detailBase.extend({
      publicationStatus: z.literal('failed'),
      startedAt: publicationTime,
      failedAt: publicationTime.nullable(),
    }),
  ])
  .openapi('CatalogItemPublishDetail');
const params = z.object({ variantId: z.string().regex(/^variant_[A-Za-z0-9_-]+$/) });
const errors = {
  400: {
    description: 'Invalid request.',
    content: problemContent,
  },
  403: {
    description: 'Same-origin operator request required.',
    content: problemContent,
  },
  409: {
    description: 'Item or content requires review.',
    content: problemContent,
  },
  ...operatorAccessErrorResponses,
  503: {
    description: 'Publication unavailable. Retry the retained operation.',
    content: problemContent,
  },
};

export function registerInternalPublicationRoutes(app: AppOpenApi) {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/internal/variants/{variantId}/publication',
      operationId: 'readCatalogItemPublication',
      tags: ['Internal catalog'],
      summary: 'Read linked content and any retained item publication.',
      request: { params },
      responses: {
        200: { description: 'Publication detail.', content: { 'application/json': { schema: detailSchema } } },
        ...errors,
      },
    }),
    async (context) => {
      const prisma = createPrismaClient(context.env);
      const variantId = context.req.valid('param').variantId;
      try {
        const catalog = new PrismaStoreItemOptionRepository(prisma);
        const item = await catalog.findByVariantId(parseVariantId(variantId));
        const record = item && (await catalog.findByStoreItem(item));
        if (!record?.cmsSourceId || record.catalogRevision < 1 || !context.env.CMS_RUNTIME)
          throw new CatalogPriceConflictError('Item setup is incomplete.');
        const cms = createCmsItemPublicationGateway(context.env.CMS_RUNTIME.getByName('editorial'), context.req.raw);
        const source = await cms.read(record);
        const pending = await prisma.catalogOperation.findFirst({
          where: { variantId: record.variantId, kind: 'item_publish', status: { not: 'completed' } },
        });
        const retained = pending && (await new D1CatalogOperationRepository(context.env.COMMERCE_DB).find(pending.id));
        const receipt = retained?.results.publicationId
          ? await cms.readPublication(retained.results.publicationId)
          : null;
        const requiresLiveConfirmation =
          productEnvironmentProfileFromBindings(context.env).workerDeploymentTarget === 'prd';
        const detail = detailSchema.parse({
          ...source,
          expectedRevision: record.catalogRevision,
          availability: record.catalogAvailability,
          requiresLiveConfirmation,
          operationStatus: retained?.status ?? null,
          publicationStatus: receipt?.status ?? null,
          startedAt: retained && pending ? pending.createdAt.getTime() : null,
          ...(receipt?.status === 'failed' ? { failedAt: receipt.completedAt ?? null } : {}),
          pending: retained?.results.cmsRevision
            ? {
                operationId: retained.id,
                expectedRevision: retained.expectedRevision,
                cmsRevision: retained.results.cmsRevision,
                confirmLivePublication: requiresLiveConfirmation,
                retryPublication: false,
              }
            : null,
        });
        const actions =
          detail.publicationStatus === 'live'
            ? undefined
            : [
                apiAction({
                  href: apiPath('api', 'internal', 'variants', variantId, 'publication'),
                  method: 'POST',
                  operationRef: 'publishCatalogItem',
                  parameters: {
                    body: {
                      ...(detail.pending ? { operationId: detail.pending.operationId } : {}),
                      cmsRevision: detail.cmsRevision,
                      expectedRevision: detail.expectedRevision,
                    },
                    path: { variantId },
                  },
                  rel: 'publish-item',
                }),
              ];
        return jsonNoStore(context.json(addHypermedia(detail, publicationLinks(variantId), actions), 200));
      } catch (error) {
        return error instanceof CatalogPriceConflictError
          ? jsonError(context, {
              code: 'catalog_conflict',
              message: 'Complete item setup before publishing.',
              status: 409,
            })
          : jsonError(context, {
              code: 'catalog_temporarily_unavailable',
              message: 'Publication detail is unavailable.',
              status: 503,
            });
      } finally {
        await prisma.$disconnect();
      }
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/api/internal/variants/{variantId}/publication',
      operationId: 'publishCatalogItem',
      tags: ['Internal catalog'],
      summary: 'Publish an item without changing its Price or opening stock.',
      request: {
        params,
        headers: z.object({ origin: z.string().optional(), 'x-blackbox-request': z.string().optional() }),
        body: { required: true, content: { 'application/json': { schema: catalogItemPublishSchema } } },
      },
      responses: {
        200: { description: 'Retained publication status.', content: { 'application/json': { schema: resultSchema } } },
        ...errors,
      },
    }),
    async (context) => {
      if (
        context.req.header('origin') !== new URL(context.req.url).origin ||
        context.req.header('x-blackbox-request') !== '1'
      )
        return jsonError(context, {
          code: 'forbidden',
          message: 'Same-origin operator request required.',
          status: 403,
        });
      const prisma = createPrismaClient(context.env);
      const variantId = context.req.valid('param').variantId;
      try {
        if (!context.env.CMS_RUNTIME) throw new Error('CMS unavailable');
        const result = await publishCatalogItem(
          {
            environment: productEnvironmentProfileFromBindings(context.env).workerDeploymentTarget,
            catalog: new PrismaStoreItemOptionRepository(prisma),
            mappings: new PrismaVariantStripeMappingRepository(prisma),
            journal: new D1CatalogOperationRepository(context.env.COMMERCE_DB),
            gateway: createStripeCatalogGateway(context.env),
            cms: createCmsItemPublicationGateway(context.env.CMS_RUNTIME.getByName('editorial'), context.req.raw),
          },
          variantId,
          context.get('operatorIdentity').email,
          context.req.valid('json'),
        );
        return jsonNoStore(context.json(addHypermedia(resultSchema.parse(result), publicationLinks(variantId)), 200));
      } catch (error) {
        const conflict = error instanceof CatalogPriceConflictError || error instanceof CatalogOperationConflictError;
        if (!conflict)
          requestLogger(context).warn({
            event: 'item_publication_failed',
            ...normalizeUnknownError(error),
            ...(error instanceof CmsPublicationRequestError ? { upstreamStatus: error.upstreamStatus } : {}),
          });
        return conflict
          ? jsonError(context, {
              code: 'catalog_conflict',
              message: 'Item or content changed. Reload before publishing.',
              status: 409,
            })
          : jsonError(context, {
              code: 'catalog_temporarily_unavailable',
              message: 'Publication interrupted. Check the same operation again.',
              status: 503,
            });
      } finally {
        await prisma.$disconnect();
      }
    },
  );
}

function publicationLinks(variantId: string) {
  return [
    apiLink({
      href: apiPath('api', 'internal', 'variants', variantId, 'publication'),
      rel: 'self',
    }),
    apiLink({
      href: apiPath('api', 'internal', 'variants', variantId, 'stock'),
      rel: 'stock',
    }),
    apiLink({
      href: apiPath('api', 'internal', 'variants', variantId, 'price'),
      rel: 'price',
    }),
  ];
}
