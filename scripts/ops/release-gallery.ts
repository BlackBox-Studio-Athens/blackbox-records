import {
  changedPublicationFields,
  publicationValueKey,
  readEditorialBooleans,
  readTypedValues,
} from '@blackbox/content-model';
import { z } from 'zod';
import type { StaffClient } from './access';
import { cmsIdOf, OpsError, type GalleryAdd } from './arguments';
import { publishSavedContent, reviewSavedContent } from './content-publication';
import { cmsIdSchema, revisionToken } from './staff-contracts';
import { editorialResult, readResult, uploadArtwork } from './staff-operations';

const releasePath = '/_emdash/api/content/releases';
const fields = z.record(z.string(), z.json());
const releaseDocument = z.strictObject({
  // EmDash supplies native metadata beyond the revision and editorial fields.
  item: z.object({
    id: cmsIdSchema,
    slug: z.string().min(1),
    status: z.enum(['draft', 'published', 'scheduled', 'archived']),
    liveRevisionId: cmsIdSchema.nullable(),
    draftRevisionId: cmsIdSchema.nullish(),
    data: fields,
  }),
  _rev: revisionToken,
});
const gallerySchema = z.array(
  z.strictObject({
    image: z.object({ id: cmsIdSchema }).catchall(z.json()),
    image_alt: z.string(),
  }),
);

function galleryOf(data: Record<string, z.output<typeof fields>[string]>) {
  return readResult(gallerySchema, data.gallery ?? [], 'Release gallery');
}

// Match the Staff editor's local media projection for the native save body.
function editableValue(value: z.output<ReturnType<typeof z.json>>): typeof value {
  if (Array.isArray(value)) return value.map(editableValue);
  if (!value || typeof value !== 'object') return value;
  if (value.provider === 'local' && typeof value.id === 'string') return { id: cmsIdOf(value.id) };
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, editableValue(child)]));
}

export async function addReleaseGalleryImage(
  client: StaffClient,
  command: GalleryAdd,
  artwork: FormData,
  operationId: string,
  report: (message: string) => void,
) {
  const lookup = 'id' in command.release ? command.release.id : command.release.slug;
  const current = editorialResult(releaseDocument, await client.request(`${releasePath}/${lookup}`), 'Release lookup');
  const { item } = current;
  const id = cmsIdOf(item.id);
  if (('id' in command.release ? id : item.slug) !== lookup) {
    throw new OpsError('Release lookup returned a different record.');
  }
  if (
    item.status !== 'published' ||
    !item.liveRevisionId ||
    (item.draftRevisionId && item.draftRevisionId !== item.liveRevisionId)
  ) {
    throw new OpsError(`Release ${id} has an unpublished revision. Resolve it in Staff before appending a photo.`);
  }
  const gallery = galleryOf(item.data);
  const imageId = await uploadArtwork(client, artwork);
  report(`Artwork uploaded as ${imageId}.`);
  const existing = gallery.find(({ image }) => image.id === imageId);
  if (existing) {
    if (existing.image_alt !== command.alt)
      throw new OpsError(`Release ${id} already uses that photo with other alt text.`);
    report(`Release ${id} already contains photo ${imageId} in its saved live revision.`);
    if (!command.publish) return true;
  }

  const expectedGallery = existing ? gallery : [...gallery, { image: { id: imageId }, image_alt: command.alt }];
  const data = Object.fromEntries(
    // The same stored-to-editor conversion as Staff's editorData: typed legacy values and native 0/1 flags as booleans.
    Object.entries({
      ...readEditorialBooleans('releases', readTypedValues('releases', item.data)),
      gallery: expectedGallery,
    }).map(([key, value]) => [key, editableValue(value as z.output<ReturnType<typeof z.json>>)]),
  );
  const saved = existing
    ? current
    : editorialResult(
        releaseDocument,
        await client.request(`${releasePath}/${id}`, {
          method: 'PUT',
          retry: false,
          body: { _rev: current._rev, data },
        }),
        'Release gallery save',
      );
  if (
    saved.item.id !== id ||
    saved.item.slug !== item.slug ||
    (!existing &&
      (saved._rev === current._rev ||
        saved.item.liveRevisionId !== item.liveRevisionId ||
        !saved.item.draftRevisionId ||
        saved.item.draftRevisionId === saved.item.liveRevisionId)) ||
    publicationValueKey(galleryOf(saved.item.data)) !== publicationValueKey(expectedGallery)
  ) {
    throw new OpsError(`The Release ${id} gallery save could not be confirmed. Check its saved revision in Staff.`);
  }
  if (!existing) report(`Release ${id} draft revision ${saved.item.draftRevisionId} includes photo ${imageId}.`);
  if (!command.publish) return true;

  const record = { collection: 'releases', recordId: id, expectedRevision: saved._rev };
  const { entry, baseline } = await reviewSavedContent(client, record, 'Release gallery');
  const changed = changedPublicationFields(entry);
  if (
    !entry.before ||
    changed.some((field) => field !== 'gallery') ||
    publicationValueKey(galleryOf(entry.before)) !== publicationValueKey(gallery) ||
    publicationValueKey(galleryOf(entry.after)) !== publicationValueKey(expectedGallery)
  ) {
    throw new OpsError(
      `The Release ${id} website review differs from the planned gallery change. Review the saved revision in Staff.`,
    );
  }
  if (changed.length === 0) {
    report(`Release ${id} gallery status live.`);
    return true;
  }
  return publishSavedContent(client, record, baseline, operationId, 'Release gallery', report);
}
