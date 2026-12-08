import { ClipboardCheck, RefreshCw } from 'lucide-react';
import type { Count, Read } from '../../lib/backend/editorial-api';
import { getInternalStockApiBaseUrl } from '../../lib/backend/internal-stock-api';
import { useStaffReviewCount } from '../../lib/staff-todo-query';
import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from '../ui/sidebar';
import { railLinkSize, reviewChangesHref } from './shell-places';

/** What Review changes shows. A failed read or a lower bound of zero stays reachable as unconfirmed. */
export type ReviewChangesState =
  { kind: 'checking' } | { kind: 'none' } | { kind: 'some'; label: string } | { kind: 'unconfirmed' };

export function reviewChangesState(read: Read<Count> | undefined, failed: boolean): ReviewChangesState {
  if (!read) return failed ? { kind: 'unconfirmed' } : { kind: 'checking' };
  if (read.kind === 'unavailable') return { kind: 'unconfirmed' };
  const count = read.value;
  if (count.total) return count.count ? { kind: 'some', label: String(count.count) } : { kind: 'none' };
  return count.atLeast ? { kind: 'some', label: `${count.atLeast}+` } : { kind: 'unconfirmed' };
}

function reviewName(state: ReviewChangesState): string {
  switch (state.kind) {
    case 'checking':
      return 'Checking changes…';
    case 'none':
      return 'No changes to review';
    case 'some':
      return `Review changes, ${state.label} waiting`;
    case 'unconfirmed':
      return 'Review changes, count unconfirmed';
    default:
      return state satisfies never;
  }
}

/** The sidebar's Review changes entry. On Overview it shares the To do read; elsewhere it reads only the count. */
export default function ReviewChangesControl({ overview, current }: { overview: boolean; current: boolean }) {
  const read = useStaffReviewCount(getInternalStockApiBaseUrl(), overview);
  const state = reviewChangesState(read.lastAvailableData ?? read.data, !!read.error);
  const name = reviewName(state);
  const { state: sidebar, isMobile } = useSidebar();
  const title = sidebar === 'collapsed' && !isMobile ? name : undefined;
  if (state.kind === 'checking' || state.kind === 'none')
    return (
      <SidebarMenuItem>
        <SidebarMenuButton asChild title={title} className={`staff-side-link staff-side-muted ${railLinkSize}`}>
          <span role="status">
            {state.kind === 'checking' ? (
              <RefreshCw aria-hidden="true" className="staff-spin" />
            ) : (
              <ClipboardCheck aria-hidden="true" />
            )}
            <span>{name}</span>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        title={title}
        isActive={current}
        className={`staff-side-link staff-review-link ${railLinkSize}`}
      >
        <a
          href={reviewChangesHref}
          aria-label={name}
          aria-current={current ? 'page' : undefined}
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            if (!window.dispatchEvent(new Event('staff:review-changes', { cancelable: true }))) event.preventDefault();
          }}
        >
          <ClipboardCheck aria-hidden="true" />
          <span>Review changes</span>
        </a>
      </SidebarMenuButton>
      {state.kind === 'some' && (
        <SidebarMenuBadge className="staff-chip staff-chip-primary" aria-hidden="true">
          {state.label}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}
