import { CircleCheck, CircleX, Clock3, TriangleAlert } from 'lucide-react';
import type { OrderStatus } from './internal-order-api';

export const paymentLabels: Record<OrderStatus, string> = {
  pending_payment: 'Pending payment',
  paid: 'Paid',
  not_paid: 'Not paid',
  needs_review: 'Needs review',
};

export function formatOrderTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Europe/Athens',
      }).format(new Date(value))
    : 'Unknown';
}

export function OrderStatusLabel({ status }: { status: OrderStatus | 'pending' | 'delivered' }) {
  const Icon =
    status === 'paid' || status === 'delivered'
      ? CircleCheck
      : status === 'needs_review'
        ? TriangleAlert
        : status === 'not_paid'
          ? CircleX
          : Clock3;
  return (
    <span className={`order-status order-status--${status}`}>
      <Icon size={17} aria-hidden="true" />
      {status === 'pending' ? 'Email pending' : status === 'delivered' ? 'Sent' : paymentLabels[status]}
    </span>
  );
}
