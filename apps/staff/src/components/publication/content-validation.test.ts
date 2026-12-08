import { describe, expect, it } from 'vitest';
import { validateCmsDraft } from '@blackbox/content-model';
import { bandcampRecordingFromInput, getContentValidation, youtubeVideoId } from './content-validation';

describe('content validation adapter', () => {
  it('reads navigation checkboxes in the 0/1 form EmDash stores, but writes need booleans', () => {
    const stored = { title: 'Who we are', url: '/about/', order: 5, show_in_header: 1, show_in_footer: 0 };
    expect(getContentValidation('navigation', stored).valid).toBe(true);
    expect(validateCmsDraft('navigation', { ...stored, show_in_header: true, show_in_footer: false })).toEqual([]);
    expect(validateCmsDraft('navigation', stored)).toEqual(['show_in_header: Use true or false.']);
  });

  it('returns field paths for required and constrained values', () => {
    const result = getContentValidation('news', {
      title: ' ',
      date: '2026-02-30',
      summary: 'Copy',
      image: { id: 'image-1' },
      image_alt: 'Cover',
      section_label: null,
    });

    expect(result.valid).toBe(false);
    expect(result.byPath.title).toEqual(['Enter a value.']);
    expect(result.byPath.date).toBeDefined();
    expect(result.firstPath).toBe('title');
  });

  it('names missing required values in plain words instead of schema wording', () => {
    const release = getContentValidation('releases', { title: 'Barren Point', artist: '' });
    expect(release.byPath.artist).toEqual(['Choose an artist.']);
    expect(release.byPath.cover_image).toEqual(['Choose an image.']);
    expect(release.byPath.cover_image_alt).toEqual(['Enter a value.']);
    const distro = getContentValidation('distro', {});
    expect(distro.byPath.format).toEqual(['Choose an option.']);
    expect(distro.byPath.order).toEqual(['Enter a number.']);
    expect(getContentValidation('shows', {}).byPath.lineup).toEqual(['Add at least one.']);
  });

  it('keeps optional blanks valid and indexes nested row errors', () => {
    const result = getContentValidation('artists', {
      title: 'Artist',
      genre: 'Rock',
      bio: 'Biography',
      image: { provider: 'local', id: 'image-1', width: 1200, height: 1600 },
      image_alt: 'Artist portrait',
      country: null,
      profile_links: [{ label: '', url: 'unsafe' }],
    });

    expect(result.byPath['profile_links.0.label']).toEqual(['Enter a value.']);
    expect(result.byPath['profile_links.0.url']).toBeDefined();
    expect(result.byPath.country).toBeUndefined();
  });
});

it('accepts YouTube video URLs and rejects other hosts and malformed identities', () => {
  expect(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe('dQw4w9WgXcQ');
  expect(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  expect(youtubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  expect(youtubeVideoId('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
  expect(youtubeVideoId('javascript:alert(1)')).toBeNull();
});

it('reads the Bandcamp player URL from pasted embed code or a bare src', () => {
  // Bandcamp's default light share code is stored with the house dark appearance.
  const src =
    'https://bandcamp.com/EmbeddedPlayer/album=1012756998/size=large/bgcol=ffffff/linkcol=0687f5/transparent=true/';
  const houseSrc =
    'https://bandcamp.com/EmbeddedPlayer/album=1012756998/size=large/bgcol=0d0d0d/linkcol=f5f5f5/artwork=big/transparent=true/';
  expect(
    bandcampRecordingFromInput(
      `<iframe style="border: 0" src="${src}" seamless><a href="https://x.bandcamp.com">X</a></iframe>`,
    )?.player.embedUrl,
  ).toBe(houseSrc);
  expect(bandcampRecordingFromInput(` ${src} `)?.player.embedUrl).toBe(houseSrc);
  expect(bandcampRecordingFromInput('https://artist.bandcamp.com/album/example')).toBeNull();
  expect(bandcampRecordingFromInput('<iframe src="https://evil.example/EmbeddedPlayer/album=1/"></iframe>')).toBeNull();
});
