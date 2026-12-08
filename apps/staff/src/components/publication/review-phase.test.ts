import { expect, it } from 'vitest';
import { requestNotFound, reviewPhase, type ReviewPhase } from './review-phase';

const request = { id: '00000000-0000-4000-8000-000000000000', records: [] };
const pending = { id: request.id, status: 'pending' as const, requestedAt: 1 };

it('moves one review through submit, queue, stages and settlement', () => {
  let phase: ReviewPhase = { kind: 'reviewing', stale: false };
  phase = reviewPhase(phase, { type: 'stale' });
  expect(phase).toEqual({ kind: 'reviewing', stale: true });
  phase = reviewPhase(phase, { type: 'submitted', request });
  expect(reviewPhase(phase, { type: 'status', operation: null })).toMatchObject({ problem: requestNotFound });
  phase = reviewPhase(phase, { type: 'status', operation: { ...pending, stage: 'queued' } });
  phase = reviewPhase(phase, { type: 'queued' });
  expect(phase).toMatchObject({ kind: 'publishing', queued: true });
  phase = reviewPhase(phase, { type: 'status', operation: { ...pending, stage: 'verifying' } });
  expect(phase).toMatchObject({ kind: 'publishing', queued: false, operation: { stage: 'verifying' } });
  expect(reviewPhase(phase, { type: 'queued' })).toBe(phase);
  expect(reviewPhase(phase, { type: 'status', operation: { ...pending, status: 'live' } })).toMatchObject({
    kind: 'published',
    request,
  });
  expect(reviewPhase(phase, { type: 'status', operation: { ...pending, status: 'failed' } }).kind).toBe('failed');
  const refused = reviewPhase(phase, {
    type: 'refused',
    refusal: { reason: 'Website changed.', action: 'review-again' },
  });
  expect(refused).toEqual({
    kind: 'refused',
    refusal: { reason: 'Website changed.', action: 'review-again' },
    request: null,
    runs: {},
  });
  expect(reviewPhase(refused, { type: 'status', operation: pending })).toBe(refused);
});
