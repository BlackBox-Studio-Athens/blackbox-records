import { ContentPublicationError, type PublicationRejectionCode } from '../../lib/backend/content-publication-api';

/** The one action a refused review or publication offers. */
export type RefusalAction = 'review-again' | 'include-dependency' | 'open-entry' | 'check-status' | 'retry' | 'sign-in';
/** `action` is null when only a label administrator can resolve it; the reason says so. */
export type PublicationRefusal = { reason: string; action: RefusalAction | null };

export const refusalActionLabel: Record<RefusalAction, string> = {
  'review-again': 'Review again',
  'include-dependency': 'Include the dependency',
  'open-entry': 'Open entry to fix',
  'check-status': 'Check status',
  retry: 'Retry',
  'sign-in': 'Sign in again',
};

const refusalActions: Record<PublicationRejectionCode, RefusalAction | null> = {
  publication_conflict: 'review-again',
  publication_forbidden: 'sign-in',
  publication_baseline_missing: null,
  publication_unavailable: 'retry',
  invalid_publication_request: 'review-again',
  incomplete_drafts: 'open-entry',
  entry_already_updating: 'check-status',
  website_changed: 'review-again',
  selected_draft_changed: 'review-again',
  publication_request_conflict: 'check-status',
  publication_dependency_required: 'include-dependency',
  no_publishable_changes: 'review-again',
  publication_selection_unavailable: 'review-again',
  publication_selection_too_large: 'review-again',
};

export const fallbackRefusal = 'The website update was not accepted. Review the changes again.';

/** Reads the closed rejection code; `publication_conflict` stands for any code this client does not know. */
export function publicationRefusal(error: unknown): PublicationRefusal {
  if (!(error instanceof ContentPublicationError))
    return { reason: 'Publication could not be confirmed. Retry sends the same request.', action: 'retry' };
  return {
    reason: error.code === 'publication_conflict' || !error.message ? fallbackRefusal : error.message,
    action: error.code in refusalActions ? refusalActions[error.code] : 'review-again',
  };
}
