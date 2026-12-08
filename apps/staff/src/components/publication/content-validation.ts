import {
  BandcampRecording,
  getCmsContentIssues,
  getPublicationProductConditionIssues,
  type CmsCollection,
  type CmsContentIssue,
} from '@blackbox/content-model';
import { editorialWriteData } from '../../lib/backend/editorial-api';

export type ContentValidation = {
  valid: boolean;
  issues: CmsContentIssue[];
  byPath: Record<string, string[]>;
  firstPath?: string | undefined;
};

function contentPath(path: string | Array<string | number>): string {
  return Array.isArray(path) ? path.join('.') : path;
}

const schemaRequired =
  /^(?:Too small: expected (\w+) to have >=1 \w+|Invalid input: expected (\w+), received (?:undefined|null)|Invalid option: .*)$/;

/** Plain words for a missing required value; the schema's own wording is for developers. */
function requiredMessage(path: ReadonlyArray<string | number>, message: string): string {
  const required = schemaRequired.exec(message);
  if (!required) return message;
  const field = String(path.at(-1) ?? '');
  if (field === 'artist') return 'Choose an artist.';
  if (/(?:image|poster)$/.test(field)) return 'Choose an image.';
  switch (required[1] ?? required[2]) {
    case undefined:
      return 'Choose an option.';
    case 'array':
      return 'Add at least one.';
    case 'number':
      return 'Enter a number.';
    default:
      return 'Enter a value.';
  }
}

export function getContentValidation(collection: CmsCollection, data: Record<string, unknown>): ContentValidation {
  const issues = [
    ...getCmsContentIssues(collection, editorialWriteData(data)).map((issue) => ({
      path: issue.path.map((part) => (typeof part === 'string' ? part.replace(/_rich$/, '') : part)),
      message: requiredMessage(issue.path, issue.message),
    })),
    // The shared rule reports "path: message"; publication needs it, drafts do not.
    ...getPublicationProductConditionIssues(collection, data).map((issue) => {
      const separator = issue.indexOf(': ');
      return { path: [issue.slice(0, separator)], message: issue.slice(separator + 2) };
    }),
  ];
  const byPath: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = contentPath(issue.path);
    (byPath[key] ??= []).push(issue.message);
  }
  return {
    valid: issues.length === 0,
    issues,
    byPath,
    firstPath: issues[0] ? contentPath(issues[0].path) : undefined,
  };
}

export function contentFieldErrors(validation: ContentValidation, path: string): string[] {
  const prefix = path ? `${path}.` : '';
  return validation.issues
    .filter((issue) => {
      const issuePath = contentPath(issue.path);
      return issuePath === path || (prefix !== '' && issuePath.startsWith(prefix));
    })
    .map((issue) => issue.message);
}

export function youtubeVideoId(input: string): string | null {
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    const id =
      host === 'youtu.be'
        ? url.pathname.slice(1)
        : ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)
          ? url.pathname === '/watch'
            ? url.searchParams.get('v')
            : /^\/(?:shorts|embed)\//.test(url.pathname)
              ? url.pathname.split('/')[2]
              : null
          : null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function bandcampRecordingFromInput(input: string): BandcampRecording | null {
  const src = /<iframe\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/i.exec(input)?.[2] ?? input.trim();
  return BandcampRecording.fromEmbed(src);
}
