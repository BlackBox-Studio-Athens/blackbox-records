import { describe, expect, it } from 'vitest';
import { nextUpload, uploadItems, type UploadItem } from './upload-items';

const file = (name: string) => new File(['x'], name, { type: 'image/png' });
const kinds = (items: UploadItem[]) => items.map((item) => (item.kind === 'uploading' ? item.progress : item.kind));

describe('upload items', () => {
  it('uploads one file at a time in the order chosen', () => {
    let items = uploadItems([], { type: 'add', files: [file('a.png'), file('b.png')], keys: ['a', 'b'] });
    expect(kinds(items)).toEqual(['queued', 'queued']);
    expect(nextUpload(items)?.key).toBe('a');

    items = uploadItems(items, { type: 'start', key: 'a' });
    expect(nextUpload(items)).toBeUndefined();
    items = uploadItems(items, { type: 'progress', key: 'a', progress: 40 });
    items = uploadItems(items, { type: 'progress', key: 'a', progress: 20 });
    expect(kinds(items)).toEqual([40, 'queued']);

    items = uploadItems(items, { type: 'done', key: 'a' });
    expect(kinds(items)).toEqual(['done', 'queued']);
    expect(nextUpload(items)?.key).toBe('b');
  });

  it('keeps a failed file with its reason until Retry queues it again', () => {
    let items = uploadItems([], { type: 'add', files: [file('a.png')], keys: ['a'] });
    items = uploadItems(items, { type: 'start', key: 'a' });
    items = uploadItems(items, { type: 'fail', key: 'a', reason: 'The connection dropped.' });
    expect(items[0]).toMatchObject({ kind: 'failed', reason: 'The connection dropped.' });
    expect(nextUpload(items)).toBeUndefined();

    items = uploadItems(items, { type: 'retry', key: 'a' });
    expect(kinds(items)).toEqual(['queued']);
  });

  it('refuses other types and files over 20 MB at once, with no Retry', () => {
    const large = file('large.png');
    Object.defineProperty(large, 'size', { value: 20 * 1024 * 1024 + 1 });
    const gif = new File(['x'], 'moving.gif', { type: 'image/gif' });
    let items = uploadItems([], { type: 'add', files: [gif, large, file('ok.png')], keys: ['g', 'l', 'o'] });
    expect(kinds(items)).toEqual(['refused', 'refused', 'queued']);
    expect(nextUpload(items)?.key).toBe('o');
    items = uploadItems(items, { type: 'retry', key: 'g' });
    expect(kinds(items)).toEqual(['refused', 'refused', 'queued']);
  });

  it('ignores events that do not fit the current state', () => {
    const items = uploadItems([], { type: 'add', files: [file('a.png')], keys: ['a'] });
    expect(uploadItems(items, { type: 'done', key: 'a' })).toEqual(items);
    expect(uploadItems(items, { type: 'retry', key: 'a' })).toEqual(items);
  });
});
