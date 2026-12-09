import { Fetcher } from 'openapi-typescript-fetch';

import type {
  components as InternalApiComponents,
  operations as GeneratedInternalApiOperations,
  paths as InternalApiPaths,
} from './generated/internal/schema';

export function createInternalApiFetcher(baseUrl: string) {
  const fetcher = Fetcher.for<InternalApiPaths>();

  fetcher.configure({
    baseUrl,
    init: {
      cache: 'no-store',
    },
  });

  return fetcher;
}

export type InternalApiFetcher = ReturnType<typeof createInternalApiFetcher>;
export type { InternalApiComponents, InternalApiPaths };

type StaffWorkspaceOperation = GeneratedInternalApiOperations['readStaffWorkspace'];
type StaffRecordResponse = InternalApiComponents['schemas']['StaffRecordResponse'];

// Keep the record-specific operation type used by the Staff editor.
export type InternalApiOperations = GeneratedInternalApiOperations & {
  readStaffRecord: StaffWorkspaceOperation & {
    parameters: {
      query: { view: 'record'; collection: StaffRecordResponse['data']['workspace']['collection']; id: string };
    };
    responses: { 200: { content: { 'application/json': StaffRecordResponse } } };
  };
};
