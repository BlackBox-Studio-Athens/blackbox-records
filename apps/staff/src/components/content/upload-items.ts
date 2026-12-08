// Per-file upload state of the Images upload panel.

/** `UploadItem`: one chosen file, uploaded one at a time in the order chosen. A refused file never uploads. */
export type UploadItem = { key: string; file: File } & (
  | { kind: 'queued' }
  | { kind: 'uploading'; progress: number }
  | { kind: 'done' }
  | { kind: 'failed'; reason: string }
  | { kind: 'refused'; reason: string }
);

/** Why a chosen file cannot upload, or '' when it can; the same rule as `uploadArtwork`, applied on drop or choose. */
export function uploadRefusal(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'Only JPG, PNG and WebP images upload.';
  return file.size > 20 * 1024 * 1024 ? 'The file is larger than 20 MB.' : '';
}

export type UploadEvent =
  | { type: 'add'; files: readonly File[]; keys: readonly string[] }
  | { type: 'start'; key: string }
  | { type: 'progress'; key: string; progress: number }
  | { type: 'done'; key: string }
  | { type: 'fail'; key: string; reason: string }
  | { type: 'retry'; key: string };

/** Moves one file to its next state; events for a file in another state are ignored. */
export function uploadItems(items: readonly UploadItem[], event: UploadEvent): UploadItem[] {
  if (event.type === 'add')
    return [
      ...items,
      ...event.files.map((file, index): UploadItem => {
        const key = event.keys[index] ?? file.name;
        const reason = uploadRefusal(file);
        return reason ? { key, file, kind: 'refused', reason } : { key, file, kind: 'queued' };
      }),
    ];
  return items.map((item): UploadItem => {
    if (item.key !== event.key) return item;
    const { key, file } = item;
    switch (event.type) {
      case 'start':
        return item.kind === 'queued' ? { key, file, kind: 'uploading', progress: 0 } : item;
      case 'progress':
        return item.kind === 'uploading'
          ? { key, file, kind: 'uploading', progress: Math.min(100, Math.max(item.progress, event.progress)) }
          : item;
      case 'done':
        return item.kind === 'uploading' ? { key, file, kind: 'done' } : item;
      case 'fail':
        return item.kind === 'uploading' ? { key, file, kind: 'failed', reason: event.reason } : item;
      case 'retry':
        return item.kind === 'failed' ? { key, file, kind: 'queued' } : item;
      default:
        return event satisfies never;
    }
  });
}

/** The next file to upload, or none while one is uploading. */
export const nextUpload = (items: readonly UploadItem[]) =>
  items.some((item) => item.kind === 'uploading') ? undefined : items.find((item) => item.kind === 'queued');

export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
