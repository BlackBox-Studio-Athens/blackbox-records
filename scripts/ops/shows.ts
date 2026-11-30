import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import {
  changedPublicationFields,
  cmsContentSchemas,
  createShowsContentSchema,
  publicationRecordSchema,
  publicationReviewSchema,
} from '@blackbox/content-model';
import { z } from 'zod';
import type { StaffClient } from './access';
import { cmsIdOf, OpsError } from './arguments';
import { editorialResult, editorialSlug, readResult, uploadArtwork } from './staff-operations';

const showsPath = '/_emdash/api/content/shows';
const blackboxPath = '/_emdash/api/blackbox';
const idSchema = publicationRecordSchema.shape.recordId;
const showFileSchema = createShowsContentSchema(() => z.never())
  .omit({ poster: true })
  .strict();
type ShowInput = z.output<typeof showFileSchema>;
type Report = (message: string) => void;

export async function readShowFile(path: string): Promise<ShowInput> {
  if (/^[\\/]{2}|^\w+:\/\//.test(path)) throw new OpsError('Choose a local Show JSON file.');
  const contents = await readFile(path, 'utf8').catch(() => {
    throw new OpsError('Could not read the Show JSON file.');
  });
  let input: unknown;
  try {
    input = JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    throw new OpsError('Show file must contain valid JSON.');
  }
  const result = showFileSchema.safeParse(input);
  if (!result.success) {
    const errors = result.error.issues.map((issue) => {
      const field = issue.path.join('.') || 'file';
      if (issue.code === 'unrecognized_keys')
        return `${field}: Unexpected fields ${issue.keys.map((key) => JSON.stringify(key)).join(', ')}.`;
      return `${field}: ${issue.message}`;
    });
    throw new OpsError(`Invalid Show file:\n${errors.join('\n')}`);
  }
  return result.data;
}

const fields = z.record(z.string(), z.unknown());
const showIdentity = z.object({ id: idSchema, slug: z.string().min(1), data: fields });
const savedShow = z.object({
  item: showIdentity.extend({ draftRevisionId: idSchema.nullish(), liveRevisionId: idSchema.nullish() }),
  _rev: publicationRecordSchema.shape.expectedRevision,
});
const showPage = z.object({
  items: z.array(showIdentity.extend({ publicationState: z.enum(['draft', 'pending', 'published', 'changes']) })),
  nextCursor: z.string().min(1).nullish(),
});
const titleKey = (title: string) => title.trim().normalize('NFC').toLowerCase();

function matchesShow(data: Record<string, unknown>, show: ShowInput) {
  return typeof data.title === 'string' && titleKey(data.title) === titleKey(show.title) && data.date === show.date;
}

async function findShow(client: StaffClient, show: ShowInput, slug: string) {
  const searchParams = new URLSearchParams({ collection: 'shows', limit: '50' });
  const seen = new Set<string>();
  for (;;) {
    const page = editorialResult(
      showPage,
      await client.request(`${blackboxPath}/workspace`, { searchParams }),
      'Show lookup',
    );
    const existing = page.items.find((item) => item.slug === slug || matchesShow(item.data, show));
    if (existing || !page.nextCursor) return existing;
    if (seen.has(page.nextCursor)) throw new OpsError('Show lookup returned a repeated cursor.');
    seen.add(page.nextCursor);
    searchParams.set('cursor', page.nextCursor);
  }
}

const publicationReview = z.object({
  baseline: publicationReviewSchema.shape.baseline.unwrap(),
  entries: z
    .array(
      publicationRecordSchema.extend({ before: fields.nullable(), after: fields, issues: z.array(z.string()) }).strip(),
    )
    .length(1),
  dependencies: z.array(z.unknown()),
});

async function publishShow(
  client: StaffClient,
  show: ShowInput,
  saved: z.output<typeof savedShow>,
  operationId: string,
  report: Report,
) {
  const { item, _rev } = saved;
  const record = { collection: 'shows', recordId: item.id, expectedRevision: _rev };
  const review = readResult(
    publicationReview,
    await client.request(`${blackboxPath}/publication-review`, { body: { records: [record] } }),
    'Show publication review',
  );
  const entry = review.entries[0]!;
  if (
    entry.collection !== 'shows' ||
    entry.recordId !== item.id ||
    entry.expectedRevision !== _rev ||
    !matchesShow(entry.after, show)
  ) {
    throw new OpsError('Publication review returned a different Show or revision.');
  }
  if (entry.issues.length || review.dependencies.length) {
    throw new OpsError(`Show ${item.id} has publication issues or required dependencies. Review it in Staff.`);
  }
  if (!changedPublicationFields(entry).length) {
    report(`Show ${item.id} is already on the website.`);
    return true;
  }

  const publication = z.object({ id: z.literal(operationId), status: z.enum(['pending', 'live', 'failed']) });
  report(`Show publication operationId ${operationId}.`);
  let result = readResult(
    publication,
    await client.request(`${blackboxPath}/content-publications`, {
      body: { id: operationId, baseline: review.baseline, records: [record] },
    }),
    'Show publication',
  );
  const deadline = Date.now() + 60_000;
  while (result.status === 'pending' && Date.now() < deadline) {
    await delay(2_000);
    result = readResult(
      publication,
      await client.request(`${blackboxPath}/publications/${operationId}`),
      'Show publication status',
    );
  }
  report(`Show publication operationId ${operationId} status ${result.status}.`);
  return result.status === 'live';
}

export async function createShow(
  client: StaffClient,
  show: ShowInput,
  poster: FormData,
  publish: boolean,
  operationId: string,
  report: Report,
) {
  const title = titleKey(show.title);
  const hash = createHash('sha256').update(title).digest('hex').slice(0, 16);
  const slug = editorialSlug(title, `${show.date}-${hash}`);
  const existing = await findShow(client, show, slug);
  let saved: z.output<typeof savedShow>;
  let data: Record<string, unknown>;
  if (existing) {
    report(`Existing Show ${existing.id} (${existing.publicationState}).`);
    if (existing.slug !== slug || !matchesShow(existing.data, show) || existing.publicationState !== 'draft') {
      return !publish || existing.publicationState === 'published';
    }
    saved = editorialResult(savedShow, await client.request(`${showsPath}/${existing.id}`), 'Show draft lookup');
    if (
      saved.item.id !== existing.id ||
      saved.item.slug !== slug ||
      saved.item.liveRevisionId ||
      !matchesShow(saved.item.data, show)
    ) {
      throw new OpsError('The existing Show changed. Load it in Staff before publishing.');
    }
    data = saved.item.data;
  } else {
    const image = await uploadArtwork(client, poster);
    report(`Poster uploaded as ${image}.`);
    const { ticketUrl, facebookUrl, posterAlt, ...fields } = show;
    data = {
      ...fields,
      ticket_url: ticketUrl,
      facebook_url: facebookUrl,
      poster_alt: posterAlt,
      poster: { id: image },
    };
    saved = editorialResult(savedShow, await client.request(showsPath, { body: { slug, data } }), 'Show create');
    if (saved.item.slug !== slug) throw new OpsError('Show create returned a different slug.');
  }

  const id = cmsIdOf(saved.item.id);
  if (!saved.item.draftRevisionId) {
    report(`Show ${id} is saved. Creating its private revision.`);
    const draft = readResult(
      cmsContentSchemas.shows.extend({ poster: z.object({ id: idSchema }) }),
      { ...data, facebook_url: data.facebook_url || undefined, billing: data.billing ?? undefined },
      'Saved Show fields',
    );
    saved = editorialResult(
      savedShow,
      await client.request(`${showsPath}/${id}`, { method: 'PUT', body: { _rev: saved._rev, data: draft } }),
      'Show draft save',
    );
    if (saved.item.id !== id || !saved.item.draftRevisionId)
      throw new OpsError(`No private revision confirmed for Show ${id}.`);
  }
  report(`Show ${id} draft revision ${saved.item.draftRevisionId}.`);
  return !publish || publishShow(client, show, saved, operationId, report);
}
