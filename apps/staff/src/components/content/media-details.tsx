// The image preview and details sheet shared by the Images page and the image picker. No search or upload code,
// so the Images page does not pull the picker's controls into its chunk.
import { useEffect, useRef, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { acquireLenisModalLock } from '../../lib/lenis-scroll';
import { editorialMediaUrl, type EditorialMedia } from '../../lib/backend/editorial-api';
import { AspectRatio } from '../ui/aspect-ratio';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';

export function MediaImage({
  item,
  base,
  className = '',
  crop = false,
}: {
  item: EditorialMedia;
  base: string;
  className?: string;
  crop?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const url =
    typeof window === 'undefined' ? '' : editorialMediaUrl(item, new URL(base || window.location.origin).origin);
  return url && !failed ? (
    <img
      src={url}
      alt={item.alt ?? ''}
      loading="lazy"
      style={{ objectFit: crop ? 'cover' : 'contain' }}
      className={`h-full w-full object-contain ${className}`}
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="flex h-full min-h-24 items-center justify-center gap-2 text-sm text-muted-foreground">
      <ImageIcon className="size-5" aria-hidden="true" />
      Preview unavailable
    </span>
  );
}

/** The image details sheet of the Images library. */
export function MediaDetailSheet({
  base,
  detail,
  trigger,
  onClose,
}: {
  base: string;
  detail: EditorialMedia | null;
  trigger: React.RefObject<HTMLElement | null>;
  onClose(): void;
}) {
  const detailScrollRootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const scrollRoot = detailScrollRootRef.current;
    if (!detail || !scrollRoot) return;
    return acquireLenisModalLock(scrollRoot);
  }, [detail]);
  return (
    <Sheet
      open={!!detail}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        ref={detailScrollRootRef}
        className="cms-surface w-full overflow-y-auto sm:max-w-xl"
        data-lenis-scroll-root
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
      >
        <SheetHeader>
          <SheetTitle className="break-all pr-8">{detail?.filename}</SheetTitle>
          <SheetDescription>Image details. Changes to your content are saved separately.</SheetDescription>
        </SheetHeader>
        {detail && (
          <div className="grid gap-6 p-6">
            <AspectRatio ratio={1}>
              <MediaImage item={detail} base={base} />
            </AspectRatio>
            <dl className="grid gap-2 text-sm">
              <dt className="text-muted-foreground">Filename</dt>
              <dd className="break-all">{detail.filename}</dd>
              {!!detail.width && !!detail.height && (
                <>
                  <dt className="mt-3 text-muted-foreground">Dimensions</dt>
                  <dd>
                    {detail.width} × {detail.height} px
                  </dd>
                </>
              )}
              <dt className="mt-3 text-muted-foreground">Library description</dt>
              <dd>{detail.alt || 'No library description. Describe the image when adding it to content.'}</dd>
            </dl>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
