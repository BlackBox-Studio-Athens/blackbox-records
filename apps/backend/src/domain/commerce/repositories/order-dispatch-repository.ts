import type { ShippingEmailKind } from './paid-order-delivery-repository';

/** One shipping message exactly as staff approved it. */
export type ShippingEmailCopy = { recipient: string; subject: string; html: string; text: string };
export type SavedShippingEmail = ShippingEmailCopy & {
  id: string;
  kind: ShippingEmailKind;
  createdAt: string;
  createdBy: string;
  sentAt: string | null;
};

export type OrderDispatch = {
  orderId: string;
  lockerUsed: { lockerId: string; name: string } | null;
  parcelNumbers: string[];
  shippingEmailSuppressed: boolean;
  shippedAt: string | null;
  updatedAt: string;
  updatedBy: string;
};

export interface OrderDispatchRepository {
  listByOrderIds(orderIds: string[]): Promise<OrderDispatch[]>;
  /** Changes the shipped mark only when the current mark matches `expectedShipped`. */
  set(input: {
    orderId: string;
    lockerUsed?: { lockerId: string; name: string };
    parcelNumbers?: string[];
    shipped: boolean;
    sendShippingEmail?: boolean;
    /** Saved with a newly queued shipping email; delivery and retries send this copy. */
    shippingEmail?: ShippingEmailCopy;
    expectedShipped: boolean;
    operatorEmail: string;
    at: Date;
  }): Promise<'updated' | 'conflict'>;
  /** Changes the recorded carrier facts of a shipped order and queues one correction, unless the record moved on. */
  correct(input: {
    orderId: string;
    lockerUsed: { lockerId: string; name: string } | null;
    parcelNumbers: string[];
    expectedUpdatedAt: string;
    /** When the latest correction's delivery last changed, or null without one; a newer state is a conflict. */
    expectedCorrectionAt: string | null;
    email: ShippingEmailCopy;
    operatorEmail: string;
    at: Date;
  }): Promise<'updated' | 'conflict'>;
  /**
   * Queues the same saved correction again with its identity. An uncertain one keeps its first delivery window,
   * because the provider recognizes a repeat only that long.
   */
  retryCorrection(input: {
    orderId: string;
    expectedUpdatedAt: string;
    expectedCorrectionAt: string;
    uncertain: boolean;
    at: Date;
  }): Promise<'updated' | 'conflict'>;
  /** Oldest first. */
  listShippingEmails(orderId: string): Promise<SavedShippingEmail[]>;
}
