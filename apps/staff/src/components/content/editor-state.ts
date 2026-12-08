// Closed states of the content workspace and its editor.

/** What the Website workspace shows. */
export type WorkspaceView =
  | { kind: 'pages' }
  | { kind: 'footer' }
  | { kind: 'media' }
  | { kind: 'entries' }
  | { kind: 'review'; intent: 'review' | 'publish' };

/** The workspace's own work. Uploads and Bandcamp checks report through their fields and block leaving. */
export type EditorPhase =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'preparing'; intent: 'review' | 'publish' } | { kind: 'conflict' };

/** One editor dialog or side sheet at a time. */
export type EditorDialog =
  | { kind: 'none' }
  | { kind: 'discard-unsaved' }
  | { kind: 'discard-saved' }
  | { kind: 'trash' }
  | { kind: 'preview' }
  | { kind: 'price' };

export const noDialog: EditorDialog = { kind: 'none' };

/** The view a location asks for; review is entered from the editor, never from a URL. */
export function viewOf(params: URLSearchParams): WorkspaceView {
  const view = params.get('view');
  if (view === 'media') return { kind: 'media' };
  if (params.has('collection')) return { kind: 'entries' };
  return view === 'footer' ? { kind: 'footer' } : { kind: 'pages' };
}
