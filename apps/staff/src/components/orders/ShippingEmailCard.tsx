import { useEffect, useRef, type ReactNode } from 'react';

/** One shipping email exactly as the customer gets it, at its full height. */
export default function ShippingEmailCard({
  subject,
  meta,
  status,
  html,
}: {
  subject: string;
  meta: string;
  status: ReactNode;
  html: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    // Follows the email's own size, so fonts and images that load late cannot cut it.
    const resized = new ResizeObserver(() => {
      const height = element.contentDocument?.querySelector('table')?.getBoundingClientRect().height;
      if (height) element.style.height = `${Math.ceil(height)}px`;
    });
    const observe = () => {
      resized.disconnect();
      const content = element.contentDocument?.querySelector('table');
      if (content) resized.observe(content);
    };
    element.addEventListener('load', observe);
    observe();
    return () => {
      element.removeEventListener('load', observe);
      resized.disconnect();
    };
  }, [html]);

  return (
    <article className="order-email">
      <header>
        <strong>{subject}</strong>
        {status}
        <small className="order-muted">{meta}</small>
      </header>
      {/* No scripts run in the email; same-origin only lets Staff measure its height. Links open in a new tab. */}
      <iframe
        ref={frame}
        title={subject}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={html.replace('<head>', '<head><base target="_blank">')}
      />
    </article>
  );
}
