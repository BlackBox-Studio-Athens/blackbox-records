import { useEffect, useState } from 'react';
import { readStaffPicker, type EditorialRecord, type StaffListCollection } from '../../lib/backend/editorial-api';

/**
 * The first 50 records of a collection, for summaries and "used before" suggestions. The picker read skips the
 * website-state checks, so the editor's choices never wait on them.
 * shortcut: one page only; page through when a collection grows past 50 records.
 * Pass null to skip loading.
 */
export function useCollectionRecords(base: string, collection: StaffListCollection | null): EditorialRecord[] {
  const [records, setRecords] = useState<EditorialRecord[]>([]);
  useEffect(() => {
    if (!collection) return;
    const controller = new AbortController();
    void readStaffPicker(base, { collection, limit: 50 }, controller.signal).then(
      (page) => setRecords(page.items),
      // Suggestions and names are a convenience; the editor works without them.
      () => undefined,
    );
    return () => controller.abort();
  }, [base, collection]);
  return records;
}
