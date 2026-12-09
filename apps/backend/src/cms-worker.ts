import { astro, FetchState } from 'astro/fetch';
import { cf, finalize } from '@astrojs/cloudflare/fetch';
import { SchemaRegistry } from 'emdash';
import {
  commerceRuntimeConfigFromBindings,
  productEnvironmentProfileFromBindings,
  type AppBindings,
  type CommerceRuntimeConfig,
} from './platform/env';
import { authenticate } from './cms/auth';
import {
  contentMediaIds,
  generateServiceIds,
  isCmsCollection,
  publicationReviewSchema,
  validateCmsDraft,
  normalizeEditorialBody,
  validateCmsRevisionContent,
  type PublicationRejectionCode,
} from '@blackbox/content-model';
import { createBindingLogger } from './platform/observability';
import { DurableObject } from 'cloudflare:workers';
import { CommerceRuntime } from './index';
import { createHttpApp } from './interfaces/http/app';
import { readStaffOrderSummary, readStaffRecentlyShipped } from './application/commerce/orders';
import { verifyItemPublication } from './application/commerce/catalog-sync';
import {
  createPrismaClient,
  D1CatalogOperationRepository,
  PrismaStoreItemOptionRepository,
  PrismaVariantStripeMappingRepository,
} from './infrastructure/persistence/prisma';
import { createStripeCatalogGateway } from './infrastructure/stripe';
import {
  isSupportedCmsApiRequest,
  isCmsTokenExportRead,
  nativeEditorialWrite,
  nativeDraftCreation,
} from './middleware';
import {
  cmsNestedProblemResponse,
  cmsStringProblemResponse,
  createCmsNestedProblemBody,
  problemResponse,
} from './platform/interfaces/http/responses';
import {
  acceptSelectedPublication,
  bandcampResolutionPath,
  handleBandcampResolution,
  authenticatePreview,
  createStaffThumbnailCandidate,
  guardItemLifecycle,
  hasPendingPublication,
  handleItemArtwork,
  handleLocalPublicationRequest,
  handlePublicationRequest,
  handlePublicationWorkflow,
  InvalidPublication,
  isPreviewHost,
  itemArtworkPath,
  localPublicationRoot,
  ownedPreviewContext,
  prepareCatalogSchema,
  previewDestination,
  previewDiagnosticsPath,
  previewInputSchema,
  previewOrigin,
  previewPath,
  previewSessionResponse,
  privatePreviewHeaders,
  processRuntimePublication,
  projectArtistReference,
  pruneStoredPreviewContexts,
  publicationCatalogPath,
  publicationPublicUrl,
  publicationWorkflowPaths,
  publishedMediaPath,
  readBoundedText,
  readInventoryArtwork,
  readItemPublicationWebsite,
  readPublicationCatalog,
  readNextRuntimePublication,
  readRevisionContent,
  showLineupReferenceIssues,
  readPriceDrafts,
  readStaffWorkspace,
  writeStaffLinkOrder,
  readReleaseCatalogNumbers,
  storeClearedDistroGroup,
  releaseCatalogNumberSaveError,
  releaseCatalogNumbersResponse,
  reconcileItemPublications,
  releasePreviewContext,
  renderPreviewPage,
  reportPreviewFailure,
  retainPreviewContext,
  reviewPublication,
  selectedPublicationSchema,
  selectPreviewContent,
  serveStaffThumbnail,
  servePublishedMedia,
  staffAssetResponse,
  staffThumbnailPutOptions,
  staffThumbnailRoutePrefix,
  type RetainedPreview,
  type StaffSnapshotCache,
} from './cms';
import type { ValidatedUploadThumbnail } from './cms/media-upload';

declare const RELEASE_SOURCE_SHA: string;
const releaseSourceSha = typeof RELEASE_SOURCE_SHA === 'undefined' ? undefined : RELEASE_SOURCE_SHA;
const preflightApp = createHttpApp({ preflightOnly: true });

export { CommerceRuntime };

type CmsBindings = Omit<AppBindings, 'CMS_RUNTIME'> & {
  CMS_DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  CMS_RUNTIME: DurableObjectNamespace<CmsRuntime>;
  COMMERCE_RUNTIME: DurableObjectNamespace<CommerceRuntime>;
  CMS_HOSTNAME?: string;
  CMS_PREVIEW_HOSTNAME?: string;
  CMS_PREVIEW_POLICY_AUD?: string;
  CMS_PUBLICATION_EXPORT_TOKEN?: string;
  PUBLIC_SITE?: Fetcher;
  LOCAL_PUBLIC_ORIGIN?: string;
};

export default {
  async scheduled(controller: ScheduledController, bindings: CmsBindings) {
    const results = await Promise.allSettled([
      import('./index').then(({ default: commerce }) => commerce.scheduled(controller, bindings)),
      Promise.resolve().then(() => bindings.CMS_RUNTIME.getByName('editorial').runMaintenance()),
      // Backstop for missed pushes, exact-date closing and an emptied renderer; it never rejects.
      import('./interfaces/http/routes/preorder-projection-push').then(({ pushPreorderProjection }) =>
        pushPreorderProjection(bindings),
      ),
    ]);
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length)
      throw new AggregateError(
        failures.map((result) => result.reason),
        'Scheduled work failed',
      );
  },
  async fetch(request: Request, bindings: CmsBindings, context: ExecutionContext) {
    const url = new URL(request.url);
    if (isPreviewHost(request, bindings))
      return bindings.CMS_RUNTIME.getByName('editorial').fetchWithBindings(
        request,
        commerceRuntimeConfigFromBindings(bindings),
      );
    if (url.pathname.startsWith(publishedMediaPath))
      return servePublishedMedia(request, bindings.MEDIA, productEnvironmentProfileFromBindings(bindings));
    if (request.headers.get('Authorization')?.startsWith('Bearer ec_pat_') && !isCmsTokenExportRead(request))
      return cmsForbidden(url.pathname);
    if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/internal/')) {
      // The entry answers preflights, so their release headers name the deployed Worker,
      // not the Durable Object's possibly older code.
      if (request.method === 'OPTIONS') return preflightApp.fetch(request, bindings, context);
      return bindings.COMMERCE_RUNTIME.getByName('store').fetchWithBindings(
        request,
        commerceRuntimeConfigFromBindings(bindings),
      );
    }
    if (url.pathname.startsWith(staffThumbnailRoutePrefix)) {
      try {
        const identity = await authenticate(request);
        if (identity.role < 30) throw new Error('Unauthorized');
      } catch {
        return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
      }
      return serveStaffThumbnail(request, bindings.MEDIA);
    }
    const staffStaticRequest =
      ['GET', 'HEAD'].includes(request.method) &&
      !url.pathname.startsWith('/_emdash/') &&
      !url.pathname.startsWith('/api/') &&
      !publicationWorkflowPaths.has(url.pathname) &&
      !isCmsTokenExportRead(request);
    if (staffStaticRequest) {
      try {
        await authenticate(request);
      } catch {
        return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
      }
      const response = await bindings.ASSETS.fetch(request);
      return staffAssetResponse(request, response);
    }
    try {
      // Staff and workflow credentials are verified inside the CMS object before private responses.
      if (bindings.PRODUCT_ENVIRONMENT === 'LOCAL') {
        if (!publicationWorkflowPaths.has(url.pathname) && !isCmsTokenExportRead(request)) await authenticate(request);
      } else if (url.hostname !== bindings.CMS_HOSTNAME) throw new Error('Unauthorized hostname');
    } catch {
      return cmsForbidden(url.pathname);
    }
    if (url.pathname.startsWith('/api/internal/')) {
      return bindings.COMMERCE_RUNTIME.getByName('store').fetchWithBindings(
        request,
        commerceRuntimeConfigFromBindings(bindings),
      );
    }
    return bindings.CMS_RUNTIME.getByName('editorial').fetchWithBindings(
      request,
      commerceRuntimeConfigFromBindings(bindings),
    );
  },
} satisfies ExportedHandler<CmsBindings>;

function publicationProblem(status: number, code: PublicationRejectionCode, error: string, detail?: string) {
  return cmsStringProblemResponse(status, error, { code, detail });
}

const publicationReviewPath = '/_emdash/api/blackbox/publication-review';
const publicationSubmitPath = '/_emdash/api/blackbox/content-publications';

function cmsForbidden(pathname: string) {
  if ([publicationReviewPath, publicationSubmitPath].includes(pathname))
    return publicationProblem(403, 'publication_forbidden', 'FORBIDDEN', 'Sign in again to publish.');
  return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
}

// ponytail: one editorial site per object; split by site only if we host more sites.
export class CmsRuntime extends DurableObject<CmsBindings> {
  private releaseSaveTask: Promise<void> = Promise.resolve();
  private publicationTask: Promise<void> | undefined;
  private publicationAcceptances = 0;
  private publicationWake = 0;
  private staffSnapshotCache: StaffSnapshotCache = {};

  async alarm() {
    await this.processPublications();
  }

  private async withPublicationAlarm<T>(accept: () => Promise<T>) {
    this.publicationAcceptances++;
    try {
      // Arm durably before accepting a request, without shortening an existing retry alarm.
      if (this.env.PUBLIC_SITE)
        await this.ctx.storage.transaction(async (storage) => {
          if ((await storage.getAlarm()) === null) await storage.setAlarm(Date.now() + 1000);
        });
      return await accept();
    } finally {
      this.publicationAcceptances--;
    }
  }

  private wakePublications() {
    this.publicationWake++;
    this.ctx.waitUntil(this.processPublications());
  }

  private async processPublications() {
    const renderer = this.env.PUBLIC_SITE;
    if (!renderer) return;
    if (this.publicationTask) return this.publicationTask;
    this.publicationTask = (async () => {
      const deadline = Date.now() + 10_000;
      const { storage } = this.ctx;
      let retry = await storage.get<number | { jobId: string; retryAt: number }>('publicationRetryAt');
      // Arm before processing: eviction or a lost response cannot discard pending work.
      await storage.setAlarm(Date.now() + 5000);
      const { withEmDashRuntime } = await import('emdash/middleware');
      const environment = productEnvironmentProfileFromBindings(this.env).workerDeploymentTarget;
      const localPublicOrigin = this.env.LOCAL_PUBLIC_ORIGIN ?? 'http://127.0.0.1:4321/blackbox-records/';
      if (
        environment === 'local' &&
        !/^http:\/\/127\.0\.0\.1:(?:4321|4339)\/blackbox-records\/$/.test(localPublicOrigin)
      )
        throw new Error('Invalid Local public origin.');
      await withEmDashRuntime(async (runtime) => {
        const deps = {
          db: this.env.CMS_DB,
          bucket: this.env.MEDIA,
          commerce: this.env.COMMERCE_DB,
          environment,
          renderer,
          runtime,
          publicOrigin:
            environment === 'local'
              ? localPublicOrigin
              : `https://blackbox-records-web${environment === 'uat' ? '-uat' : ''}.pages.dev`,
        };
        let settled = 0;
        const reconcile = () => reconcileItemPublications(deps.commerce, deps.db, environment);
        while (Date.now() < deadline) {
          const wake = this.publicationWake;
          const job = await readNextRuntimePublication(deps.db, environment);
          if (typeof retry === 'object' && retry.jobId === job?.id && retry.retryAt > Date.now()) {
            await storage.setAlarm(retry.retryAt);
            return;
          }
          if (retry !== undefined) {
            await storage.delete('publicationRetryAt');
            retry = undefined;
          }
          if (!job) {
            await reconcile();
            if (wake !== this.publicationWake) continue;
            if (!this.publicationAcceptances) await storage.deleteAlarm();
            // A submit can finish while the alarm deletion is in flight.
            if (wake !== this.publicationWake || this.publicationAcceptances) await storage.setAlarm(Date.now() + 1000);
            return;
          }
          if (settled >= 2 || Date.now() >= deadline) break;
          const attempt = { job, heavy: false };
          const result = await processRuntimePublication(deps, attempt);
          if (typeof result === 'number') {
            const retryAt = Date.now() + result;
            await storage.transaction(async (transaction) => {
              await transaction.put('publicationRetryAt', { jobId: job.id, retryAt });
              await transaction.setAlarm(retryAt);
            });
            if (settled) await reconcile();
            return;
          }
          settled++;
          if (attempt.heavy) break;
        }
        await storage.setAlarm(Date.now() + 1000);
        if (settled) await reconcile();
      });
    })().finally(() => {
      this.publicationTask = undefined;
    });
    return this.publicationTask;
  }

  private previewContexts = new Map<string, RetainedPreview>();
  private diagnosticLimits = new Map<string, { count: number; expires: number }>();

  private async preview(request: Request, identity: { email: string; role: number }): Promise<Response> {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();
    const generation = Number(request.headers.get('X-Preview-Generation') ?? 0);
    const headers = {
      ...privatePreviewHeaders,
      'X-Preview-Request-Id': requestId,
      'X-Preview-Generation': String(generation),
      'X-Preview-Environment': this.env.PRODUCT_ENVIRONMENT.toLowerCase(),
      ...(releaseSourceSha ? { 'X-Release-SHA': releaseSourceSha } : {}),
    };
    if (
      request.method !== 'POST' ||
      identity.role < 30 ||
      request.headers.get('Origin') !== url.origin ||
      request.headers.get('X-EmDash-Request') !== '1' ||
      !Number.isSafeInteger(generation) ||
      generation < 0 ||
      [...url.searchParams.keys()].some((key) => key !== 'view') ||
      !['detail', 'listing'].includes(url.searchParams.get('view') ?? 'detail')
    ) {
      if (request.body) await readBoundedText(request.body, 256 * 1024).catch(() => {});
      return new Response('Forbidden', { status: 403, headers });
    }
    let retainedId: string | undefined;
    try {
      const body = JSON.parse(await readBoundedText(request.body, 256 * 1024));
      if (url.pathname === '/_emdash/preview-release') {
        ownedPreviewContext(this.previewContexts, body.context, identity.email, Date.now(), this.ctx.storage.kv);
        releasePreviewContext(this.previewContexts, body.context, this.ctx.storage.kv);
        return new Response(null, { status: 204, headers });
      }
      if (!this.env.PUBLIC_SITE) throw new Error('The public renderer is unavailable. Retry preview.');
      const origin = previewOrigin(this.env, url);
      const environment = productEnvironmentProfileFromBindings(this.env).workerDeploymentTarget;
      const { withEmDashRuntime } = await import('emdash/middleware');
      const input =
        body && typeof body === 'object' && 'publication' in body
          ? { collection: body.collection, id: body.id, publication: publicationReviewSchema.parse(body.publication) }
          : previewInputSchema.parse(body);
      const selection = await withEmDashRuntime((runtime) =>
        selectPreviewContent(input, {
          runtime,
          bucket: this.env.MEDIA,
          commerce: this.env.COMMERCE_DB,
          environment,
        }),
      );
      retainedId = retainPreviewContext(
        this.previewContexts,
        {
          owner: identity.email,
          parentOrigin: url.origin,
          generation,
          requestId,
          selection,
        },
        Date.now(),
        this.ctx.storage.kv,
      );
      const base = environment === 'local' ? '/blackbox-records/' : '/';
      const frame = new URL(previewDestination(selection, url.searchParams.get('view') ?? 'detail', base), origin);
      frame.searchParams.set('__preview', retainedId);
      return Response.json({ context: retainedId, url: frame.href }, { headers });
    } catch (error) {
      if (retainedId) releasePreviewContext(this.previewContexts, retainedId, this.ctx.storage.kv);
      return Response.json(
        { error: error instanceof Error ? error.message : 'Preview could not update. Retry.' },
        { status: 422, headers },
      );
    }
  }

  private async previewRead(request: Request, bindings: CmsBindings): Promise<Response> {
    const url = new URL(request.url);
    const started = performance.now();
    let requestId: string | undefined;
    let failurePhase = 'authentication';
    let resourceType = 'frame';
    const directContext =
      /^\/_preview\/(?:media|api)\/([a-f0-9-]{36})(?:\/|$)/.exec(url.pathname)?.[1] ??
      url.searchParams.get('__preview');
    if (directContext && /^[a-f0-9-]{36}$/.test(directContext)) requestId = directContext;
    try {
      if (url.pathname === '/_preview/session') return await previewSessionResponse(request, bindings);
      const identity = await authenticatePreview(request, bindings);
      failurePhase = 'routing';
      if (!['GET', 'HEAD'].includes(request.method) || !bindings.PUBLIC_SITE) {
        if (request.body) await readBoundedText(request.body, 256 * 1024).catch(() => {});
        return new Response('Forbidden', { status: 403, headers: privatePreviewHeaders });
      }
      let path = url.pathname.replace(/^\/blackbox-records(?=\/)/, '');
      let resourcePath = url.pathname;
      if (path === '/_image') {
        const source = new URL(url.searchParams.get('href') ?? '', url);
        const sourcePath = source.pathname.replace(/^\/blackbox-records(?=\/)/, '');
        if (
          source.origin !== url.origin ||
          source.search ||
          source.hash ||
          !/^(?:\/_preview\/media\/[a-f0-9-]{36}\/[A-Za-z0-9_-]{1,128}|\/_astro\/[A-Za-z0-9_.-]+\.(?:png|jpe?g|webp|svg))$/.test(
            sourcePath,
          )
        )
          return new Response('Forbidden', { status: 403, headers: privatePreviewHeaders });
        // The public runtime's passthrough image service also returns the original bytes.
        path = sourcePath;
        resourcePath = source.pathname;
        const sourceContext = /^\/_preview\/media\/([a-f0-9-]{36})\//.exec(sourcePath)?.[1];
        if (sourceContext) requestId = sourceContext;
      }
      // Only compiled public code and fixed branding can be read without a selection.
      if (
        /^\/_astro\/[A-Za-z0-9_.-]+\.(?:m?js|css|woff2?|png|jpe?g|webp|svg)$/.test(path) ||
        /^\/assets\/images\/brand\/[A-Za-z0-9_.-]+$/.test(path) ||
        /^\/assets\/fonts\/brand\/[A-Za-z0-9_.-]+\.(?:woff2|css)$/.test(path) ||
        /^\/favicon(?:-96x96)?\.(?:svg|png|ico)$/.test(path)
      ) {
        resourceType = 'static_asset';
        failurePhase = 'static_asset';
        const asset = await bindings.PUBLIC_SITE.fetch(
          new Request(
            new URL(
              resourcePath,
              publicationPublicUrl(productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget),
            ),
            { method: request.method },
          ),
        );
        const headers = new Headers(asset.headers);
        for (const [key, value] of Object.entries(privatePreviewHeaders)) headers.set(key, value);
        return new Response(asset.body, { status: asset.status, headers });
      }
      const media = /^\/_preview\/media\/([a-f0-9-]{36})\/([A-Za-z0-9_-]{1,128})$/.exec(path);
      const api =
        /^\/_preview\/api\/([a-f0-9-]{36})(\/api\/store\/(?:capabilities|listing-prices|items\/[a-z0-9-]+(?:\/variants)?))$/.exec(
          path,
        );
      const id = media?.[1] ?? api?.[1] ?? url.searchParams.get('__preview') ?? '';
      if (id && /^[a-f0-9-]{36}$/.test(id)) requestId = id;
      resourceType = media ? 'media' : api ? 'store_api' : 'frame';
      failurePhase = 'context';
      const context = ownedPreviewContext(this.previewContexts, id, identity.email, Date.now(), this.ctx.storage.kv);
      requestId = context.requestId ?? requestId;
      const alias = /^\/assets\/catalog\/(artists|releases|news|distro)\/([^/]+)$/.exec(path);
      const aliasId =
        alias &&
        context.selection.content.records
          .filter((record) => record.collection === alias[1])
          .flatMap((record) => contentMediaIds(record.data))
          .find((id) => context.selection.media[id]?.filename === decodeURIComponent(alias[2]));
      if (media || alias) {
        resourceType = 'media';
        failurePhase = 'media';
        const item = context.selection.media[media?.[2] ?? aliasId ?? ''];
        if (!item) throw new Error('Selected image is unavailable.');
        const object = await bindings.MEDIA.get(item.key);
        if (!object || object.size !== item.size || (item.sha256 && object.checksums.toJSON().sha256 !== item.sha256)) {
          await object?.body.cancel();
          throw new Error('Selected image is unavailable.');
        }
        if (request.method === 'HEAD') await object.body.cancel();
        return new Response(request.method === 'HEAD' ? null : object.body, {
          headers: { ...privatePreviewHeaders, 'Content-Type': item.mimeType },
        });
      }
      if (api) {
        resourceType = 'store_api';
        failurePhase = 'store_api';
        const response = await bindings.COMMERCE_RUNTIME.getByName('store').fetchWithBindings(
          new Request(
            new URL(
              api[2],
              publicationPublicUrl(productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget),
            ),
            { method: 'GET', headers: { accept: 'application/json' } },
          ),
          commerceRuntimeConfigFromBindings(bindings),
        );
        if (request.method === 'HEAD') await response.body?.cancel();
        return new Response(request.method === 'HEAD' ? null : response.body, {
          status: response.status,
          headers: { ...privatePreviewHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (
        /^\/(?:api|_emdash|_preview|__publication|content|stock|_image|media|assets)(?:\/|$)/.test(path) ||
        /\/checkout(?:\/|$)/.test(path)
      )
        return new Response('Forbidden', { status: 403, headers: privatePreviewHeaders });
      failurePhase = 'render';
      const response = await renderPreviewPage(
        request,
        id,
        context,
        bindings.PUBLIC_SITE,
        productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
      );
      const logger = createBindingLogger(bindings);
      const renderLog = {
        event: 'preview_render',
        requestId,
        status: response.status,
        ms: Math.round(performance.now() - started),
        generation: context.generation,
        release: response.headers.get('X-Release-SHA') ?? releaseSourceSha,
        resourceType: 'frame',
      };
      if (response.status >= 400) logger.warn({ ...renderLog, failurePhase: 'render' });
      else logger.info(renderLog);
      if (request.method === 'HEAD') {
        await response.body?.cancel();
        return new Response(null, { status: response.status, headers: response.headers });
      }
      return response;
    } catch {
      createBindingLogger(bindings).warn({
        event: 'preview_render',
        requestId,
        status: 410,
        ms: Math.round(performance.now() - started),
        release: releaseSourceSha,
        failurePhase,
        resourceType,
      });
      return new Response('Preview is unavailable. Sign in or refresh preview.', {
        status: 410,
        headers: privatePreviewHeaders,
      });
    }
  }

  async runMaintenance() {
    if (!(await this.isInitialized())) throw new Error('CMS requires explicit initialization');
    pruneStoredPreviewContexts(this.ctx.storage.kv);
    const { runScheduledTasks } = await import('emdash/middleware');
    await runScheduledTasks();
    await this.processPublications();
    await reconcileItemPublications(
      this.env.COMMERCE_DB,
      this.env.CMS_DB,
      productEnvironmentProfileFromBindings(this.env).workerDeploymentTarget,
      (variantId, operationId) => this.verifyItemPublication(variantId, operationId),
    );
  }

  async verifyItemPublication(variantId: string, operationId: string) {
    const environment = productEnvironmentProfileFromBindings(this.env).workerDeploymentTarget;
    const prisma = createPrismaClient(this.env);
    try {
      return await verifyItemPublication(
        {
          environment,
          journal: new D1CatalogOperationRepository(this.env.COMMERCE_DB),
          catalog: new PrismaStoreItemOptionRepository(prisma),
          mappings: new PrismaVariantStripeMappingRepository(prisma),
          gateway: {
            retrieveDefaultPrice: (productId) =>
              createStripeCatalogGateway(this.env, { timeout: 3000, maxNetworkRetries: 0 }).retrieveDefaultPrice(
                productId,
              ),
          },
          readWebsite: (record, proof) =>
            readItemPublicationWebsite(this.env.CMS_DB, this.env.MEDIA, environment, record, proof),
        },
        variantId,
        operationId,
      );
    } finally {
      await prisma.$disconnect();
    }
  }

  async fetch(request: Request): Promise<Response> {
    return this.fetchWithBindings(request, commerceRuntimeConfigFromBindings(this.env));
  }

  async fetchWithBindings(request: Request, config: CommerceRuntimeConfig): Promise<Response> {
    if (
      !['POST', 'PUT'].includes(request.method) ||
      !/^\/_emdash\/api\/content\/releases(?:\/[A-Za-z0-9_-]+)?$/.test(new URL(request.url).pathname)
    )
      return this.fetchRequest(request, config);
    // Hold the inventory check through native persistence so concurrent releases cannot claim the same number.
    const previous = this.releaseSaveTask;
    let release!: () => void;
    this.releaseSaveTask = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await this.fetchRequest(request, config);
    } finally {
      release();
    }
  }

  private async fetchRequest(request: Request, config: CommerceRuntimeConfig): Promise<Response> {
    const bindings = { ...this.env, ...commerceRuntimeConfigFromBindings(config) };
    const readOpenPreorders = async () => {
      const { readPreorderProjection } = await import('./interfaces/http/routes/preorder-projection-push');
      return (await readPreorderProjection(bindings, 'preorders')).projection.items;
    };
    const url = new URL(request.url);
    if (isPreviewHost(request, bindings)) {
      const response = await this.previewRead(request, bindings);
      // Copy before RPC serialization; Local's asset router otherwise reuses binary buffers.
      const body = response.body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            controller.enqueue(chunk.slice());
          },
        }),
      );
      return new Response(body, response);
    }
    if (
      publicationWorkflowPaths.has(url.pathname) &&
      !(url.pathname === publicationCatalogPath && bindings.PRODUCT_ENVIRONMENT === 'LOCAL')
    )
      return handlePublicationWorkflow(request, {
        db: bindings.CMS_DB,
        commerce: bindings.COMMERCE_DB,
        bucket: bindings.MEDIA,
        environment: bindings.PRODUCT_ENVIRONMENT?.toLowerCase(),
        hostname: bindings.CMS_HOSTNAME,
        token: bindings.CMS_PUBLICATION_EXPORT_TOKEN,
      });
    const exportRead = isCmsTokenExportRead(request);
    if (
      exportRead &&
      (bindings.PRODUCT_ENVIRONMENT === 'LOCAL'
        ? !['127.0.0.1', 'localhost'].includes(url.hostname)
        : url.protocol !== 'https:' || url.hostname !== bindings.CMS_HOSTNAME)
    )
      return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
    if (request.headers.get('Authorization')?.startsWith('Bearer ec_pat_') && !exportRead)
      return cmsForbidden(url.pathname);
    let identity: Awaited<ReturnType<typeof authenticate>> | undefined;
    try {
      if (!exportRead) identity = await authenticate(request);
    } catch {
      return cmsForbidden(url.pathname);
    }
    if (url.pathname === previewPath || url.pathname === '/_emdash/preview-release')
      return identity
        ? this.preview(request, identity)
        : new Response('Forbidden', { status: 403, headers: privatePreviewHeaders });
    if (url.pathname === '/_emdash/api/blackbox/catalog-schema') {
      if (
        identity?.role !== 50 ||
        request.method !== 'POST' ||
        request.headers.get('Origin') !== url.origin ||
        request.headers.get('X-EmDash-Request') !== '1'
      )
        return new Response('Forbidden', { status: 403 });
      const { withEmDashRuntime } = await import('emdash/middleware');
      return withEmDashRuntime(prepareCatalogSchema);
    }
    if (url.pathname === '/_emdash/api/blackbox/release-catalog-numbers')
      return releaseCatalogNumbersResponse(request, identity, async () => {
        const { withEmDashRuntime } = await import('emdash/middleware');
        return withEmDashRuntime(readReleaseCatalogNumbers);
      });
    if (url.pathname === '/_emdash/api/blackbox/link-order') {
      if (
        !identity ||
        identity.role < 30 ||
        request.method !== 'PUT' ||
        url.search ||
        request.headers.get('Origin') !== url.origin ||
        request.headers.get('X-EmDash-Request') !== '1'
      )
        return cmsStringProblemResponse(403, 'Forbidden');
      let input: unknown;
      try {
        input = JSON.parse(await readBoundedText(request.body, 72 * 1024));
      } catch {
        return cmsStringProblemResponse(400, 'Invalid link order.', { code: 'invalid_order' });
      }
      try {
        const { withEmDashRuntime } = await import('emdash/middleware');
        const email = identity.email;
        return await withEmDashRuntime((runtime) =>
          writeStaffLinkOrder(input, {
            runtime,
            db: bindings.CMS_DB,
            environment: productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
            email,
          }),
        );
      } catch {
        return cmsStringProblemResponse(503, 'The link order could not be saved.', { code: 'order_unavailable' });
      }
    }
    if (['/_emdash/api/blackbox/workspace', '/_emdash/api/blackbox/inventory-artwork'].includes(url.pathname)) {
      if (!identity || identity.role < 30 || request.method !== 'GET')
        return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
      try {
        const { withEmDashRuntime } = await import('emdash/middleware');
        if (url.pathname.endsWith('/inventory-artwork'))
          return await withEmDashRuntime((runtime) => readInventoryArtwork(request, runtime));
        async function readVariant(variantId: string, part: 'stock' | 'selling' | 'publication') {
          try {
            const commerce = bindings.COMMERCE_RUNTIME.getByName('store');
            const target = new URL(`/api/internal/variants/${encodeURIComponent(variantId)}/${part}`, url);
            const response = await commerce.fetchWithBindings(new Request(target, request), config);
            if (response.ok) return { kind: 'ready' as const, value: await response.json() };
            await response.body?.cancel();
          } catch {
            // A failed commerce read leaves the Staff screen open with that detail unavailable.
          }
          return { kind: 'unavailable' as const };
        }
        return await withEmDashRuntime((runtime) =>
          readStaffWorkspace(request, {
            runtime,
            db: bindings.CMS_DB,
            commerce: bindings.COMMERCE_DB,
            bucket: bindings.MEDIA,
            environment: productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
            snapshotCache: this.staffSnapshotCache,
            readOpenPreorders,
            readPriceDrafts: () => readPriceDrafts(runtime, url.origin),
            readOrderSummary: () => readStaffOrderSummary(bindings, new Date()),
            readRecentlyShipped: (limit) => readStaffRecentlyShipped(bindings, limit),
            readSellingDetail: (variantId) => readVariant(variantId, 'selling'),
            readRecordCommerce: async (variantId) => {
              const [stock, selling, publication] = await Promise.all([
                readVariant(variantId, 'stock'),
                readVariant(variantId, 'selling'),
                readVariant(variantId, 'publication'),
              ]);
              return { stock, selling, publication };
            },
          }),
        );
      } catch {
        return problemResponse(
          {
            success: false,
            ...createCmsNestedProblemBody({
              status: 503,
              code: 'service_unavailable',
              error: { message: 'The workspace could not be loaded. Retry.' },
            }),
          },
          { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
        );
      }
    }
    if (url.pathname.startsWith('/_emdash/api/blackbox/review-media/')) {
      const path = /^\/_emdash\/api\/blackbox\/review-media\/([a-f0-9]{64})\/([a-f0-9]{64})$/.exec(url.pathname);
      if (
        !identity ||
        identity.role < 30 ||
        !path ||
        url.search ||
        !['GET', 'HEAD'].includes(request.method) ||
        !bindings.PUBLIC_SITE
      )
        return new Response('Not found', { status: 404 });
      const publicUrl = publicationPublicUrl(productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget);
      const response = await bindings.PUBLIC_SITE.fetch(
        new Request(new URL(`media/content/${path[1]}/${path[2]}`, publicUrl), { method: request.method }),
      );
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'private, no-store');
      return new Response(response.body, { status: response.status, headers });
    }
    if (url.pathname === publicationReviewPath) {
      if (
        !identity ||
        identity.role < 30 ||
        request.method !== 'POST' ||
        url.search ||
        request.headers.get('Origin') !== url.origin ||
        request.headers.get('X-EmDash-Request') !== '1'
      )
        return cmsForbidden(url.pathname);
      let input;
      try {
        input = publicationReviewSchema.parse(JSON.parse(await readBoundedText(request.body, 16384)));
      } catch {
        const detail = 'Review could not load. Check the selection and retry.';
        return publicationProblem(400, 'invalid_publication_request', detail, detail);
      }
      try {
        const { withEmDashRuntime } = await import('emdash/middleware');
        const result = await withEmDashRuntime((runtime) =>
          reviewPublication(input, {
            runtime,
            commerce: bindings.COMMERCE_DB,
            bucket: bindings.MEDIA,
            environment: productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
          }),
        );
        return Response.json(result.review, {
          headers: { 'Cache-Control': 'private, no-store', 'X-Publication-Review-Reads': String(result.reads) },
        });
      } catch (error) {
        if (error instanceof InvalidPublication)
          return publicationProblem(409, error.code, error.message, error.message);
        const detail = 'Review could not load. Retry.';
        return publicationProblem(400, 'publication_unavailable', detail, detail);
      }
    }
    if (url.pathname === publicationSubmitPath) {
      if (
        !identity ||
        identity.role < 30 ||
        request.method !== 'POST' ||
        url.search ||
        request.headers.get('Origin') !== url.origin ||
        request.headers.get('X-EmDash-Request') !== '1'
      )
        return cmsForbidden(url.pathname);
      let input;
      try {
        input = selectedPublicationSchema.parse(JSON.parse(await readBoundedText(request.body, 16384)));
      } catch {
        return publicationProblem(
          400,
          'invalid_publication_request',
          'INVALID_REQUEST',
          'The publication request is invalid. Review the selection and retry.',
        );
      }
      if (!bindings.PUBLIC_SITE) return publicationProblem(503, 'publication_unavailable', 'PUBLICATION_UNAVAILABLE');
      try {
        // This path publishes editorial revisions only. Commerce availability and its
        // native lifecycle guard remain owned by the separate Selling operation.
        const { withEmDashRuntime } = await import('emdash/middleware');
        const accepted = await this.withPublicationAlarm(() =>
          withEmDashRuntime((runtime) =>
            acceptSelectedPublication(input, identity.email, {
              runtime,
              commerce: bindings.COMMERCE_DB,
              db: bindings.CMS_DB,
              bucket: bindings.MEDIA,
              environment: productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
            }),
          ),
        );
        this.wakePublications();
        return Response.json(accepted, { status: 202, headers: { 'Cache-Control': 'private, no-store' } });
      } catch (error) {
        if (error instanceof InvalidPublication)
          return publicationProblem(409, error.code, 'PUBLICATION_UNAVAILABLE', error.message);
        return publicationProblem(503, 'publication_unavailable', 'PUBLICATION_UNAVAILABLE');
      }
    }
    const mutation = /^\/_emdash\/api\/content\/([a-z_]+)\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname);
    if (mutation && !['GET', 'HEAD'].includes(request.method)) {
      let pending;
      try {
        pending = await hasPendingPublication(
          bindings.CMS_DB,
          productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
          mutation[1],
          mutation[2],
        );
      } catch {
        return cmsStringProblemResponse(503, 'PUBLICATION_STATUS_UNAVAILABLE');
      }
      if (pending) return cmsStringProblemResponse(409, 'PUBLICATION_IN_PROGRESS');
    }
    if (url.pathname === previewDiagnosticsPath && identity)
      return reportPreviewFailure(request, identity, this.diagnosticLimits, createBindingLogger(this.env));
    if (url.pathname.startsWith(localPublicationRoot)) {
      if (!identity) return new Response('Forbidden', { status: 403 });
      return handleLocalPublicationRequest(request, {
        db: bindings.CMS_DB,
        environment: bindings.PRODUCT_ENVIRONMENT?.toLowerCase(),
        identity,
      });
    }
    if (url.pathname === publicationCatalogPath) {
      if (!identity || identity.role < 30 || request.method !== 'GET' || url.search)
        return new Response('Forbidden', { status: 403 });
      return Response.json(
        { data: await readPublicationCatalog(bindings.COMMERCE_DB) },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    if (url.pathname === '/_emdash/api/blackbox/item-publications/reconcile') {
      if (
        !identity ||
        identity.role < 30 ||
        request.method !== 'POST' ||
        url.search ||
        request.headers.get('Origin') !== url.origin ||
        request.headers.get('X-EmDash-Request') !== '1'
      )
        return new Response('Forbidden', { status: 403 });
      await reconcileItemPublications(
        bindings.COMMERCE_DB,
        bindings.CMS_DB,
        productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
      );
      return Response.json({ status: 'checked' }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    if (url.pathname === bandcampResolutionPath) return handleBandcampResolution(request, identity);
    if (url.pathname.startsWith('/_emdash/api/blackbox/publications') || url.pathname === itemArtworkPath) {
      if (!identity) return new Response('Forbidden', { status: 403 });
      const environment = bindings.PRODUCT_ENVIRONMENT?.toLowerCase();
      if (environment !== 'local' && environment !== 'uat' && environment !== 'prd')
        return new Response('Unavailable', { status: 503 });
      const context: Parameters<typeof handlePublicationRequest>[1] = {
        db: bindings.CMS_DB,
        environment,
        identity,
        onAccepted: () => this.wakePublications(),
        fetchCms: (path: string): Promise<Response> => {
          const headers = new Headers(request.headers);
          headers.delete('Content-Length');
          headers.delete('Content-Type');
          return this.fetch(new Request(new URL(path, url), { headers }));
        },
      };
      if (url.pathname === itemArtworkPath)
        return handleItemArtwork(request, {
          ...context,
          bucket: bindings.MEDIA,
          profile: productEnvironmentProfileFromBindings(bindings),
        });
      const handlePublication = () => handlePublicationRequest(request, { ...context, bucket: bindings.MEDIA });
      return request.method === 'POST' ? this.withPublicationAlarm(handlePublication) : handlePublication();
    }
    // Staff uses the supported REST contract; alternate writers and setup remain unavailable.
    if (!isSupportedCmsApiRequest(request)) {
      await request.body?.pipeTo(new WritableStream());
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
    }
    if (url.pathname.startsWith('/_emdash/api/admin/api-tokens')) {
      if (identity?.role !== 50) return new Response('Forbidden', { status: 403 });
      if (request.method === 'POST') {
        const body = (await request
          .clone()
          .json()
          .catch(() => null)) as { scopes?: unknown } | null;
        if (
          !body ||
          !Array.isArray(body.scopes) ||
          body.scopes.length !== 2 ||
          !body.scopes.includes('content:read') ||
          !body.scopes.includes('media:read')
        )
          return cmsNestedProblemResponse(400, { code: 'EXPORT_READ_SCOPES_REQUIRED' });
      }
    }
    if (!(await this.isInitialized())) {
      return cmsNestedProblemResponse(503, { code: 'CMS_NOT_INITIALIZED' });
    }
    let validatedThumbnail: ValidatedUploadThumbnail | undefined;
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if ((origin && origin !== url.origin) || request.headers.get('X-EmDash-Request') !== '1') {
        return new Response('Forbidden', { status: 403 });
      }
      const discard = /^\/_emdash\/api\/content\/([a-z_]+)\/([A-Za-z0-9_-]+)(\/discard-draft)?$/.exec(url.pathname);
      if (discard && (request.method === 'DELETE' || (request.method === 'POST' && discard[3]))) {
        // Check accepted publication and selling state on the server, not just in the review UI.
        const { withEmDashRuntime } = await import('emdash/middleware');
        const workspaceUrl = new URL('/_emdash/api/blackbox/workspace', url);
        workspaceUrl.search = new URLSearchParams({ collection: discard[1], id: discard[2] }).toString();
        const response = await withEmDashRuntime((runtime) =>
          readStaffWorkspace(new Request(workspaceUrl), {
            runtime,
            db: bindings.CMS_DB,
            commerce: bindings.COMMERCE_DB,
            bucket: bindings.MEDIA,
            environment: productEnvironmentProfileFromBindings(bindings).workerDeploymentTarget,
            snapshotCache: this.staffSnapshotCache,
            readOpenPreorders,
          }),
        );
        if (!response.ok) return response;
        const result = (await response.json()) as {
          data: { items: { publicationState?: string; selling?: unknown }[] };
        };
        const item = result.data.items[0];
        if (
          !item ||
          item.publicationState === 'pending' ||
          item.selling ||
          (request.method === 'DELETE' &&
            ['artists', 'releases'].includes(discard[1]) &&
            item.publicationState !== 'draft')
        )
          return cmsNestedProblemResponse(409, { code: 'DISCARD_UNAVAILABLE' });
      }
      const editorialWrite = /^\/_emdash\/api\/content\/([a-z_]+)(?:\/([A-Za-z0-9_-]+))?$/.exec(url.pathname);
      if (editorialWrite && ['POST', 'PUT'].includes(request.method)) {
        try {
          const raw = await readBoundedText(request.body, 272 * 1024);
          request = new Request(request, { body: raw });
          let payload = JSON.parse(raw) as Record<string, unknown>;
          if (
            !isCmsCollection(editorialWrite[1]) ||
            !payload.data ||
            typeof payload.data !== 'object' ||
            Array.isArray(payload.data)
          )
            throw new Error('Invalid draft.');
          if (editorialWrite[1] === 'services')
            payload.data = generateServiceIds(payload.data as Record<string, unknown>);
          const draftData = payload.data as Record<string, unknown>;
          if (Object.hasOwn(draftData, 'body')) draftData.body = normalizeEditorialBody(draftData.body);
          const issues = validateCmsDraft(editorialWrite[1], draftData);
          if (issues.length)
            return problemResponse(
              {
                success: false,
                ...createCmsNestedProblemBody({
                  status: 422,
                  code: 'invalid_editorial_save',
                  detail: 'The editorial save is invalid.',
                  error: { message: issues.join('\n') },
                }),
              },
              { status: 422, headers: { 'Cache-Control': 'private, no-store' } },
            );
          if (editorialWrite[1] === 'shows' && Array.isArray(draftData.lineup)) {
            const { withEmDashRuntime } = await import('emdash/middleware');
            const referenceIssues = await withEmDashRuntime((runtime) =>
              showLineupReferenceIssues(runtime, draftData.lineup as unknown[]),
            );
            if (referenceIssues.length)
              return cmsNestedProblemResponse(422, {
                code: 'invalid_editorial_save',
                message: referenceIssues.join('\n'),
              });
          }
          if (editorialWrite[1] === 'releases' && identity && identity.role >= 30) {
            const { withEmDashRuntime } = await import('emdash/middleware');
            const clash = await withEmDashRuntime((runtime) =>
              releaseCatalogNumberSaveError(runtime, draftData, editorialWrite[2]),
            ).catch(() =>
              cmsNestedProblemResponse(
                503,
                { message: 'Release catalog numbers could not be checked. Retry.' },
                { headers: { 'Cache-Control': 'private, no-store' } },
              ),
            );
            if (clash) return clash;
          }
          const writeHeaders = new Headers(request.headers);
          writeHeaders.delete('Content-Length');
          request = new Request(request, { headers: writeHeaders, body: JSON.stringify(payload) });
          if (request.method === 'POST' && !editorialWrite[2]) {
            payload = nativeDraftCreation(editorialWrite[1], payload);
            request = new Request(request, { body: JSON.stringify(payload) });
          }
          if (editorialWrite[1] === 'releases' && Object.hasOwn(payload.data as object, 'artist')) {
            const { withEmDashRuntime } = await import('emdash/middleware');
            const field = await withEmDashRuntime((runtime) =>
              new SchemaRegistry(runtime.db).getField('releases', 'artist'),
            );
            // Legacy columns remain writable until EmDash has migrated this field to a relation.
            if (field?.validation?.relation) {
              request = new Request(request, {
                body: JSON.stringify(nativeEditorialWrite(editorialWrite[1], payload)),
              });
            }
          }
        } catch {
          return problemResponse(
            {
              success: false,
              ...createCmsNestedProblemBody({
                status: 400,
                code: 'invalid_editorial_save',
                error: { message: 'Invalid or oversized draft.' },
              }),
            },
            { status: 400, headers: { 'Cache-Control': 'private, no-store' } },
          );
        }
      }
      if (identity && identity.role >= 30) {
        const publishing = /^\/_emdash\/api\/content\/([a-z_]+)\/([A-Za-z0-9_-]+)\/publish$/.exec(url.pathname);
        if (publishing && request.method === 'POST') {
          const raw = await readBoundedText(request.body, 16384);
          request = new Request(request, { body: raw });
          const { withEmDashRuntime } = await import('emdash/middleware');
          const valid = await withEmDashRuntime(async (runtime) => {
            const current = await runtime.handleContentGet(publishing[1], publishing[2]);
            if (!current.success || !isCmsCollection(publishing[1])) return false;
            let content = { ...current.data.item.data };
            const revisionId = current.data.item.draftRevisionId ?? current.data.item.liveRevisionId;
            if (['releases', 'news'].includes(publishing[1]) && revisionId) {
              const revision = await runtime.handleRevisionGet(revisionId);
              if (!revision.success) return false;
              content = await readRevisionContent(runtime, revision.data.item);
            }
            if (publishing[1] === 'navigation')
              for (const key of ['show_in_header', 'show_in_footer'])
                if (content[key] === 0 || content[key] === 1) content[key] = content[key] === 1;
            return validateCmsRevisionContent(publishing[1], content).length === 0;
          });
          if (!valid)
            return problemResponse(
              {
                success: false,
                ...createCmsNestedProblemBody({
                  status: 422,
                  code: 'invalid_editorial_save',
                  error: { message: 'Complete the highlighted fields before publishing.' },
                }),
              },
              { status: 422, headers: { 'Cache-Control': 'private, no-store' } },
            );
        }
        const lifecycle = await guardItemLifecycle(request, bindings.COMMERCE_DB, (path) => {
          const headers = new Headers(request.headers);
          headers.delete('Content-Length');
          headers.delete('Content-Type');
          return this.fetch(new Request(new URL(path, url), { headers }));
        });
        if (lifecycle) return lifecycle;
        const distroPublish = /^\/_emdash\/api\/content\/distro\/([A-Za-z0-9_-]+)\/publish$/.exec(url.pathname);
        if (distroPublish && request.method === 'POST')
          await storeClearedDistroGroup(bindings.CMS_DB, { entryId: distroPublish[1] });
      }
      if (url.pathname.startsWith('/_emdash/api/media')) {
        if (url.pathname.replace(/\/+$/, '') !== '/_emdash/api/media' || request.method !== 'POST') {
          await request.body?.pipeTo(new WritableStream());
          return cmsNestedProblemResponse(405, { code: 'UNSUPPORTED_MEDIA_ACTION' });
        }
        const { validateImageUpload } = await import('./cms/media-upload');
        const upload = await validateImageUpload(request);
        if (upload instanceof Response) return upload;
        validatedThumbnail = upload.thumbnail;
      }
      if (request.method === 'PUT' && /^\/_emdash\/api\/content\/[^/]+\/[^/]+$/.test(url.pathname)) {
        const body = (await request
          .clone()
          .json()
          .catch(() => null)) as Record<string, unknown> | null;
        // Metadata uses another upstream write path; only revision-backed saves are proven here.
        if (
          !body ||
          typeof body._rev !== 'string' ||
          !body._rev.trim() ||
          !body.data ||
          typeof body.data !== 'object' ||
          Array.isArray(body.data) ||
          Object.keys(body).some((key) => !['_rev', 'data', 'slug', 'skipRevision', 'references'].includes(key))
        ) {
          return cmsNestedProblemResponse(400, { code: 'INVALID_EDITORIAL_SAVE' });
        }
      }
    }
    const state = new FetchState(request);
    // Astro only consumes waitUntil here; DurableObjectState provides that lifecycle hook.
    const asset = await cf(state, bindings, this.ctx as unknown as ExecutionContext);
    let response = asset ?? finalize(state, await astro(state));
    if (
      response.ok &&
      (/^\/_emdash\/api\/content\/(?:releases|news)(?:\/[^/]+)?$/.test(url.pathname) ||
        /^\/_emdash\/api\/revisions\/[^/]+$/.test(url.pathname))
    ) {
      const payload = (await response.clone().json()) as {
        data?: {
          item?: { collection?: string; entryId?: string; data: Record<string, unknown>; references?: unknown };
        };
      };
      const item = payload.data?.item;
      if (item) {
        if (item.collection && ['releases', 'news'].includes(item.collection) && item.entryId) {
          const { withEmDashRuntime } = await import('emdash/middleware');
          item.data = await withEmDashRuntime((runtime) =>
            readRevisionContent(runtime, { collection: item.collection!, entryId: item.entryId!, data: item.data }),
          );
        } else item.data = projectArtistReference(item).data;
        const headers = new Headers(response.headers);
        headers.delete('Content-Length');
        response = Response.json(payload, { status: response.status, headers });
      }
    }
    if (validatedThumbnail && [200, 201].includes(response.status)) {
      try {
        const payload = (await response
          .clone()
          .json()
          .catch(() => null)) as {
          data?: { item?: { storageKey?: unknown } };
        } | null;
        const storageKey = payload?.data?.item?.storageKey;
        const candidate =
          typeof storageKey === 'string' ? createStaffThumbnailCandidate(storageKey, validatedThumbnail.bytes) : null;
        if (!candidate) throw new Error('Staff thumbnail candidate is invalid.');
        await bindings.MEDIA.put(candidate.key, candidate.bytes, staffThumbnailPutOptions(candidate));
      } catch {
        createBindingLogger(bindings).warn({ event: 'staff_thumbnail_store_failed', status: response.status });
      }
    }
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }

  private async isInitialized() {
    if (this.env.PRODUCT_ENVIRONMENT === 'LOCAL') return true;
    try {
      // Hosted requests never bootstrap or reseed an empty CMS. Deployment owns initialization.
      const row = await this.env.CMS_DB.prepare('SELECT 1 AS initialized FROM _emdash_collections LIMIT 1').first<{
        initialized: number;
      }>();
      return row?.initialized === 1;
    } catch {
      return false;
    }
  }
}
