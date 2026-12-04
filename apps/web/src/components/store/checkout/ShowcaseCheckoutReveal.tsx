import { useEffect, useId, useRef } from 'react';

import { Button } from '@/components/ui/button';

import blackBoxLogo from './showcase-cabin/blackbox-logo.webp?url';
import stripeWordmark from './showcase-cabin/stripe-wordmark.svg?url';
import volumeOneArtwork from './showcase-cabin/vol-i.webp?url';
import volumeTwoArtwork from './showcase-cabin/vol-ii.webp?url';
import './showcase-checkout-reveal.css';

const showcases = {
  'vol-i': {
    title: 'Vol. I',
    venue: 'AN Club · 5 Dec 2026',
    artwork: volumeOneArtwork,
    tracks: [
      { artist: 'Sidus', title: 'Embrace The Void', id: '3280471987' },
      { artist: 'Afterwise', title: 'SilverFeedsSilence', id: '2461449138' },
    ],
  },
  'vol-ii': {
    title: 'Vol. II',
    venue: 'AUX Club · 19 Dec 2026',
    artwork: volumeTwoArtwork,
    tracks: [
      { artist: 'Mass Culture', title: 'Dismantling the Knots', id: '3213769423' },
      { artist: 'Their Methlab', title: 'Arctic Funk', id: '2040052443' },
      { artist: 'The No Futures', title: "Hassly (I Can't)", id: '2403502674' },
    ],
  },
} as const;

const meterBars = Array.from({ length: 11 }, (_, index) => index);

function trackIndex(seed: string, count: number) {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  }
  return (hash >>> 0) % count;
}

export function ShowcaseCheckoutReveal({
  volume,
  selectionSeed,
  savingsText,
  totalText,
  paymentNotice,
  onContinue,
}: {
  volume: keyof typeof showcases;
  selectionSeed: string;
  savingsText: string;
  totalText: string;
  paymentNotice?: string;
  onContinue: () => void;
}) {
  const showcase = showcases[volume];
  const track = showcase.tracks[trackIndex(selectionSeed, showcase.tracks.length)] ?? showcase.tracks[0];
  const playerUrl = `https://bandcamp.com/EmbeddedPlayer/track=${track.id}/size=small/bgcol=333333/linkcol=e3b56c/transparent=true/`;
  const id = useId();
  const reveal = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const artwork = reveal.current;
    const frame = player.current;
    const bars = meter.current?.querySelectorAll('i');
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;

    function stopMeter() {
      window.clearInterval(timer);
      timer = undefined;
    }

    function syncMotion() {
      artwork?.toggleAttribute('data-artwork-paused', document.hidden);
      if (document.hidden || reducedMotion?.matches) stopMeter();
      else if (timer === undefined) {
        timer = window.setInterval(() => {
          bars?.forEach((bar) => {
            if (Math.random() < 0.32) {
              bar.style.setProperty('--showcase-meter-offset', ((Math.random() - 0.5) * 0.2).toFixed(3));
            }
          });
        }, 340);
      }
    }

    function hidePage() {
      stopMeter();
      artwork?.setAttribute('data-artwork-paused', '');
      frame?.removeAttribute('src');
    }

    function restorePage(event: PageTransitionEvent) {
      if (!event.persisted) return;
      frame?.setAttribute('src', playerUrl);
      syncMotion();
    }

    syncMotion();
    document.addEventListener('visibilitychange', syncMotion);
    reducedMotion?.addEventListener('change', syncMotion);
    window.addEventListener('pagehide', hidePage);
    window.addEventListener('pageshow', restorePage);
    return () => {
      stopMeter();
      document.removeEventListener('visibilitychange', syncMotion);
      reducedMotion?.removeEventListener('change', syncMotion);
      window.removeEventListener('pagehide', hidePage);
      window.removeEventListener('pageshow', restorePage);
    };
  }, [playerUrl]);

  return (
    <article
      aria-labelledby={`${id}-title`}
      className="showcase-checkout-reveal"
      data-showcase-checkout-reveal
      data-volume={volume}
      ref={reveal}
    >
      <header className="showcase-checkout-reveal__header">
        <img src={blackBoxLogo} alt="BlackBox Records" width={104} height={26} />
        <p id={`${id}-discount`}>Discount code applied</p>
      </header>
      <div className="showcase-checkout-reveal__hero">
        <div className="showcase-checkout-reveal__heading">
          <h3 id={`${id}-title`} aria-describedby={`${id}-discount`} tabIndex={-1} ref={heading}>
            Showcase <span>{showcase.title}</span>
          </h3>
          <p>{showcase.venue}</p>
        </div>
        <div className="showcase-checkout-reveal__art" aria-hidden="true">
          <img className="showcase-checkout-reveal__artwork" src={showcase.artwork} alt="" />
          {volume === 'vol-i' ? (
            <div className="showcase-checkout-reveal__foam">
              <img src={showcase.artwork} alt="" />
            </div>
          ) : (
            <div className="showcase-checkout-reveal__window-light" />
          )}
        </div>
      </div>
      <div className="showcase-checkout-reveal__body">
        <p className="showcase-checkout-reveal__thanks">Thank you for being part of this and supporting the scene</p>
        <div className="showcase-checkout-reveal__player">
          <div className="showcase-checkout-reveal__track">
            <strong>{track.title}</strong>
            <span>{track.artist}</span>
          </div>
          <div className="showcase-checkout-reveal__meter" aria-hidden="true" ref={meter}>
            {meterBars.map((bar) => (
              <i key={bar} />
            ))}
          </div>
          <iframe
            className="showcase-checkout-reveal__audio"
            title={`Play ${track.title} by ${track.artist} on Bandcamp`}
            ref={player}
            src={playerUrl}
            referrerPolicy="no-referrer"
          />
        </div>
        <dl className="showcase-checkout-reveal__order" id={`${id}-order`}>
          <dt>15% off</dt>
          <dd>{savingsText} saved</dd>
          <dt>
            Order total <small>incl. delivery</small>
          </dt>
          <dd>{totalText}</dd>
        </dl>
        {paymentNotice && (
          <p className="showcase-checkout-reveal__notice" data-review-site-checkout-warning id={`${id}-payment-notice`}>
            {paymentNotice}
          </p>
        )}
        <Button
          className="showcase-checkout-reveal__continue"
          type="button"
          onClick={onContinue}
          aria-label="Continue to payment with Stripe"
          aria-describedby={`${id}-order${paymentNotice ? ` ${id}-payment-notice` : ''}`}
        >
          <span>Continue to payment</span>
          <img src={stripeWordmark} alt="" width={36} />
        </Button>
      </div>
    </article>
  );
}
