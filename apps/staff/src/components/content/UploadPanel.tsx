// The Images upload panel: a drop zone and one row per chosen file with its own progress and Retry.
// Loaded when the panel opens; it stays mounted after Hide so the queue keeps going.
import { useEffect, useId, useReducer, useRef } from 'react';
import { Check, RefreshCw, Upload } from 'lucide-react';
import { uploadArtwork, type EditorialMedia } from '../../lib/backend/editorial-api';
import { Button } from '../ui/button';
import { fileSize, nextUpload, uploadItems, type UploadItem } from './upload-items';

/** Rows that still need the member: waiting, uploading or failed. Hide keeps them on screen. */
const open = (item: UploadItem) => item.kind === 'queued' || item.kind === 'uploading' || item.kind === 'failed';

function UploadRow({ item, onRetry }: { item: UploadItem; onRetry(): void }) {
  return (
    <li className="lst-upload" data-kind={item.kind}>
      <div className="lst-upload-name">
        <span className="truncate">{item.file.name}</span>
        <span className="lst-upload-size">{fileSize(item.file.size)}</span>
      </div>
      {item.kind === 'uploading' && (
        <div className="lst-upload-progress">
          <div
            className="lst-progress"
            role="progressbar"
            aria-label={`Uploading ${item.file.name}`}
            aria-valuenow={item.progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${item.progress}%` }} />
          </div>
          <span className="lst-upload-state">{item.progress}%</span>
        </div>
      )}
      {item.kind === 'queued' && <span className="lst-upload-state">Waiting</span>}
      {item.kind === 'done' && (
        <span className="lst-upload-state">
          <Check aria-hidden="true" />
          Uploaded
        </span>
      )}
      {item.kind === 'failed' && (
        <div className="lst-upload-failed">
          <span>Not uploaded. {item.reason}</span>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}
      {item.kind === 'refused' && <span className="lst-upload-failed">Not added. {item.reason}</span>}
    </li>
  );
}

export default function UploadPanel({
  base,
  chooseRequest,
  collapsed,
  onCollapse,
  onUploaded,
}: {
  base: string;
  /** Changes when Upload images asks for the file chooser. */
  chooseRequest: number;
  /** Hide collapses the drop zone and finished rows; waiting, running and failed rows stay. */
  collapsed: boolean;
  onCollapse(collapsed: boolean): void;
  onUploaded(image: EditorialMedia): void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [items, dispatch] = useReducer(uploadItems, []);
  const active = useRef<string | null>(null);
  const leaving = useRef<AbortController | null>(null);
  const uploaded = useRef(onUploaded);
  uploaded.current = onUploaded;
  const next = nextUpload(items);
  const busy = items.some((item) => item.kind === 'queued' || item.kind === 'uploading');
  const rows = collapsed ? items.filter(open) : items;
  // One line for screen readers: it changes when a file finishes, fails or is refused, never with progress.
  const summary = (
    [
      ['done', 'uploaded'],
      ['failed', 'not uploaded'],
      ['refused', 'not added'],
    ] as const
  )
    .map(([kind, word]) => [items.filter((item) => item.kind === kind).length, word] as const)
    .filter(([count]) => count)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ');

  // Leaving the Images page stops the running upload; the browser asks before a reload or close mid-upload.
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  useEffect(() => {
    if (chooseRequest) input.current?.click();
  }, [chooseRequest]);

  // One file at a time, in the order chosen. `active` stops a second start of the same attempt.
  useEffect(() => {
    if (!next || active.current === next.key) return;
    const { key, file } = next;
    active.current = key;
    dispatch({ type: 'start', key });
    uploadArtwork(base, file, leaving.current?.signal, (progress) => dispatch({ type: 'progress', key, progress }))
      .then((image) => {
        dispatch({ type: 'done', key });
        uploaded.current(image);
      })
      .catch((error: unknown) =>
        dispatch({
          type: 'fail',
          key,
          reason: error instanceof Error ? error.message : 'The image could not be uploaded. Try again.',
        }),
      )
      .finally(() => {
        active.current = null;
      });
  }, [base, next]);

  function add(files: File[]) {
    if (files.length) dispatch({ type: 'add', files, keys: files.map(() => crypto.randomUUID()) });
  }

  return (
    <>
      <p className="sr-only" aria-live="polite">
        {summary}
      </p>
      <section
        className="lst-upload-panel"
        aria-labelledby={`${id}-heading`}
        data-collapsed={collapsed || undefined}
        hidden={collapsed && !rows.length}
      >
        <div className="lst-upload-head">
          <h2 id={`${id}-heading`}>Upload</h2>
          <Button variant="ghost" aria-expanded={!collapsed} onClick={() => onCollapse(!collapsed)}>
            {collapsed ? 'Show' : 'Hide'}
          </Button>
        </div>
        <label
          className="lst-drop"
          hidden={collapsed}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            add([...event.dataTransfer.files]);
          }}
        >
          <Upload aria-hidden="true" />
          <span>
            Drop images here or <span className="lst-link">choose files</span>
          </span>
          <span className="lst-drop-hint">JPG, PNG or WebP, up to 20 MB each.</span>
          <input
            ref={input}
            className="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = '';
              add(files);
            }}
          />
        </label>
        {rows.length > 0 && (
          <ul className="lst-uploads">
            {rows.map((item) => (
              <UploadRow key={item.key} item={item} onRetry={() => dispatch({ type: 'retry', key: item.key })} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
