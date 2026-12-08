// The Images library page: a grid of images, search by filename and the upload panel.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { type LucideIcon, ChevronDown, RefreshCw, Upload, X } from 'lucide-react';
import listStyles from './content-lists.css?inline';
import { useStaffRead } from '../../lib/staff-query';
import { editorialRequest, type EditorialList, type EditorialMedia } from '../../lib/backend/editorial-api';
import { Button } from '../ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group';
import { MediaDetailSheet, MediaImage } from './media-details';
import { plural } from './list-model';

const UploadPanel = lazy(() => import('./UploadPanel'));

/** `MediaRead`: the library read. The media read has no total, so the page counts what it shows. */
type MediaRead =
  | { kind: 'loading'; previous: EditorialMedia[] }
  | { kind: 'ready'; items: EditorialMedia[]; cursor: string | undefined }
  | { kind: 'empty' }
  | { kind: 'no-results' }
  | { kind: 'failed'; reason: string };

const shown = (read: MediaRead) => (read.kind === 'ready' ? read.items : read.kind === 'loading' ? read.previous : []);
// shortcut: a filename substring stands in for the media search; ask the media read for the match if they differ.
const matches = (image: EditorialMedia, search: string) => image.filename.toLowerCase().includes(search.toLowerCase());

/** Search comes from ContentApp, which keeps the shell's shared icon chunk whole (Overview budget). */
export default function ImagesPage({ base, Search }: { base: string; Search: LucideIcon }) {
  const [query, setQuery] = useState('');
  const [read, setRead] = useState<MediaRead>({ kind: 'loading', previous: [] });
  // Once opened, the panel stays mounted so Hide keeps its queue, failed rows and Retry.
  const [panel, setPanel] = useState<'closed' | 'open' | 'collapsed'>('closed');
  const [chooseRequest, setChooseRequest] = useState(0);
  const [detail, setDetail] = useState<EditorialMedia | null>(null);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const sequence = useRef(0);
  /** Images uploaded on this page, newest first; every read keeps those that match the search. */
  const uploads = useRef<EditorialMedia[]>([]);
  const items = shown(read);
  const search = query.trim();

  async function load(more?: string) {
    const request = ++sequence.current;
    const previous = items;
    setRead({ kind: 'loading', previous: more ? previous : [] });
    try {
      const params = new URLSearchParams({ limit: '25', mimeType: 'image/jpeg,image/png,image/webp' });
      if (search) params.set('q', search);
      if (more) params.set('cursor', more);
      const page = await editorialRequest<EditorialList<EditorialMedia>>(base, `media?${params}`);
      if (sequence.current !== request) return;
      const listed = more
        ? [...previous, ...page.items.filter((item) => !previous.some(({ id }) => id === item.id))]
        : page.items;
      const next = [
        ...uploads.current.filter((image) => matches(image, search) && !listed.some(({ id }) => id === image.id)),
        ...listed,
      ];
      setRead(
        next.length
          ? { kind: 'ready', items: next, cursor: page.nextCursor }
          : search
            ? { kind: 'no-results' }
            : { kind: 'empty' },
      );
      if (!next.length && !search) setPanel('open');
    } catch {
      if (sequence.current === request) setRead({ kind: 'failed', reason: 'Check your connection and try again.' });
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 300);
    return () => {
      window.clearTimeout(timer);
      sequence.current++;
    };
  }, [base, query]);
  useStaffRead(['images', base, query], () => load());

  return (
    <section className="staff-page lst-page" aria-labelledby="lst-images-heading">
      <style href="staff-content-lists" precedence="staff-feature">
        {listStyles}
      </style>
      <header className="lst-titlebar">
        <div>
          <h1 id="lst-images-heading" className="staff-page-title">
            Images
          </h1>
          {items.length > 0 && <p className="lst-total">{plural(items.length, 'image', 'images')} shown</p>}
        </div>
        <div className="lst-adds">
          <Button
            onClick={() => {
              setPanel('open');
              setChooseRequest((count) => count + 1);
            }}
          >
            <Upload aria-hidden="true" />
            Upload images
          </Button>
        </div>
      </header>

      {panel !== 'closed' && (
        <Suspense fallback={null}>
          <UploadPanel
            base={base}
            chooseRequest={chooseRequest}
            collapsed={panel === 'collapsed'}
            onCollapse={(collapsed) => setPanel(collapsed ? 'collapsed' : 'open')}
            onUploaded={(image) => {
              uploads.current = [image, ...uploads.current.filter(({ id }) => id !== image.id)];
              // A running read merges the upload itself; a search that the file does not match keeps it out.
              if (!matches(image, search)) return;
              setRead((current) =>
                current.kind === 'ready'
                  ? { ...current, items: [image, ...current.items.filter(({ id }) => id !== image.id)] }
                  : current.kind === 'empty' || current.kind === 'no-results'
                    ? { kind: 'ready', items: [image], cursor: undefined }
                    : current,
              );
            }}
          />
        </Suspense>
      )}

      <div className="lst-toolbar" role="search">
        <InputGroup className="lst-search lst-control">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search images by filename"
            placeholder="Search by filename…"
            maxLength={200}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </InputGroup>
      </div>

      {items.length > 0 && (
        <ul className="lst-grid" aria-label="Images" aria-busy={read.kind === 'loading'}>
          {items.map((image) => (
            <li key={image.id}>
              <button
                type="button"
                className="lst-tile"
                aria-label={`Open ${image.filename}`}
                onClick={(event) => {
                  detailTrigger.current = event.currentTarget;
                  setDetail(image);
                }}
              >
                <span className="lst-tile-image">
                  <MediaImage item={image} base={base} crop />
                </span>
                <span className="lst-tile-name">{image.filename}</span>
                {!!image.width && !!image.height && (
                  <span className="lst-tile-size">
                    {image.width} × {image.height}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {read.kind === 'loading' && !items.length && (
        <div className="lst-message" role="status">
          <p>Loading images…</p>
        </div>
      )}
      {read.kind === 'empty' && (
        <div className="lst-message">
          <p>No images yet. Upload one to use it across your content.</p>
        </div>
      )}
      {read.kind === 'no-results' && (
        <div className="lst-message">
          <p>No images match “{search}”.</p>
          <Button variant="outline" onClick={() => setQuery('')}>
            <X aria-hidden="true" />
            Clear search
          </Button>
        </div>
      )}
      {read.kind === 'failed' && (
        <div className="lst-message" role="alert">
          <p>The images could not be read. {read.reason}</p>
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}
      {read.kind === 'ready' && read.cursor && (
        <div className="lst-pager">
          <Button variant="outline" onClick={() => void load(read.cursor)}>
            Show more images
            <ChevronDown aria-hidden="true" />
          </Button>
        </div>
      )}
      <MediaDetailSheet base={base} detail={detail} trigger={detailTrigger} onClose={() => setDetail(null)} />
    </section>
  );
}
