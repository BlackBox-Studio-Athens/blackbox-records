import { boxNowTrackingUrl } from '@coding-tree-io/boxnow-widget';
import { Mail, Truck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Button } from '../ui/button';
import type { InternalOrder, ShippingEmail, ShippingEmailFacts, ShippingEmailPreview } from './internal-order-api';
import { formatOrderTime, OrderStatusLabel } from './order-status';
import ShippingEmailCard from './ShippingEmailCard';
import StaffLockerMap from './StaffLockerMap';

const PARCEL_NUMBER = /^\d{10}$/;
const MAX_PARCELS = 5;

/** Each action returns an error message for staff, or its result (null when there is nothing to show). */
export type DispatchActions = {
  setDispatch: (shipped: boolean, sendShippingEmail?: boolean, facts?: ShippingEmailFacts) => Promise<string | null>;
  correctShipping: (change: ShippingEmailFacts & { expectedUpdatedAt: string }) => Promise<string | null>;
  previewShippingEmail: (
    request: ShippingEmailFacts & { correction: boolean },
  ) => Promise<ShippingEmailPreview | string>;
  listShippingEmails: () => Promise<ShippingEmail[] | string>;
};

type Locker = { lockerId: string; name: string };

function chosenLocker(order: InternalOrder): Locker | null {
  return order.fulfillment.kind === 'current' ? order.fulfillment.shippingLocker : null;
}

const shippingDelivery = (order: InternalOrder) => order.deliveries.find(({ kind }) => kind === 'shopper_shipping');
const correctionDelivery = (order: InternalOrder) =>
  order.deliveries.find(({ kind }) => kind === 'shopper_shipping_correction');

/** Stable, so React runs it once when a new step replaces the control that had focus. */
const focusOnMount = (heading: HTMLElement | null) => heading?.focus();

function StepHeading({ focus, children }: { focus: boolean; children: ReactNode }) {
  return (
    <h2 tabIndex={-1} ref={focus ? focusOnMount : undefined}>
      {children}
    </h2>
  );
}

/** The mark-shipped and correction steps: fill in, check the exact email, then send. */
function ShippingForm({
  order,
  mode,
  moveFocus,
  sendsEmail,
  emailChoice,
  savedEmails,
  onPreview,
  onSubmit,
  onCancel,
}: {
  order: InternalOrder;
  mode: 'ship' | 'correct';
  moveFocus: boolean;
  sendsEmail: boolean;
  emailChoice?: (busy: boolean) => ReactNode;
  savedEmails?: ReactNode;
  onPreview: DispatchActions['previewShippingEmail'];
  onSubmit: (facts: ShippingEmailFacts) => Promise<string | null>;
  onCancel?: () => void;
}) {
  const { dispatch } = order;
  const customerLocker = chosenLocker(order);
  const correct = mode === 'correct';
  const startLocker = dispatch.lockerUsed ?? (correct ? null : customerLocker);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ email: ShippingEmailPreview; facts: ShippingEmailFacts } | null>(null);
  const [returned, setReturned] = useState(false);
  const [editingLocker, setEditingLocker] = useState(!startLocker);
  const [lockerEntry, setLockerEntry] = useState<'map' | 'manual'>('map');
  const [lockerName, setLockerName] = useState(startLocker?.name ?? '');
  const [lockerId, setLockerId] = useState(startLocker?.lockerId ?? '');
  const [lockerChangeReason, setLockerChangeReason] = useState<'locker_full' | 'other'>('locker_full');
  const [parcelNumbers, setParcelNumbers] = useState(dispatch.parcelNumbers.length ? dispatch.parcelNumbers : ['']);
  const [note, setNote] = useState('');
  const enteredNumbers = parcelNumbers.map((value) => value.trim()).filter(Boolean);
  const firstValidNumber = enteredNumbers.find((value) => PARCEL_NUMBER.test(value));
  const enteredLockerId = lockerId.trim();
  // A correction explains the locker only when it changes it; the first email already explained the earlier one.
  const lockerChanged =
    Boolean(customerLocker && enteredLockerId && enteredLockerId !== customerLocker.lockerId) &&
    !(correct && enteredLockerId === dispatch.lockerUsed?.lockerId);

  function readFacts(): ShippingEmailFacts | string {
    if (enteredNumbers.some((value) => !PARCEL_NUMBER.test(value)))
      return 'Each parcel number must be exactly 10 digits.';
    if (new Set(enteredNumbers).size !== enteredNumbers.length) return 'Each parcel number can be entered only once.';
    const name = lockerName.trim();
    if (Boolean(name) !== Boolean(enteredLockerId))
      return 'Enter both the locker name and its ID, or leave both empty.';
    const trimmedNote = note.trim();
    if (correct) {
      if (dispatch.lockerUsed && !enteredLockerId) return 'Choose the locker you used.';
      if (dispatch.parcelNumbers.length && !enteredNumbers.length) return 'Enter the parcel number.';
      if (
        !trimmedNote &&
        enteredLockerId === (dispatch.lockerUsed?.lockerId ?? '') &&
        enteredNumbers.join() === dispatch.parcelNumbers.join()
      )
        return 'Change the locker or parcel number, or add a note.';
    }
    return {
      ...(name && enteredLockerId ? { lockerUsed: { lockerId: enteredLockerId, name } } : {}),
      ...(enteredNumbers.length ? { parcelNumbers: enteredNumbers } : {}),
      ...(sendsEmail && lockerChanged ? { lockerChangeReason } : {}),
      ...(sendsEmail && trimmedNote ? { note: trimmedNote } : {}),
    };
  }

  async function submit(facts: ShippingEmailFacts) {
    setError('');
    setBusy(true);
    const failure = await onSubmit(facts);
    setBusy(false);
    if (failure) setError(failure);
  }

  async function next() {
    const facts = readFacts();
    if (typeof facts === 'string') return setError(facts);
    if (!sendsEmail) return submit(facts);
    setError('');
    setBusy(true);
    const email = await onPreview({ ...facts, correction: correct });
    setBusy(false);
    if (typeof email === 'string') setError(email);
    else setPreview({ email, facts });
  }

  const errorText = error && (
    <p className="order-field__error" role="alert">
      {error}
    </p>
  );

  if (preview)
    return (
      <>
        <StepHeading key="review" focus>
          {correct ? 'Check the correction, then send' : 'Check the email, then send'}
        </StepHeading>
        <ShippingEmailCard
          subject={preview.email.subject}
          html={preview.email.html}
          meta={`To ${preview.email.recipient}`}
          status={<span className="order-status order-status--pending">Not sent yet</span>}
        />
        {errorText}
        <div className="order-dispatch-actions">
          <Button disabled={busy} onClick={() => void submit(preview.facts)}>
            {correct ? <Mail aria-hidden="true" /> : <Truck aria-hidden="true" />}
            {busy ? 'Sending…' : correct ? 'Send correction' : 'Mark shipped and send'}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setError('');
              setReturned(true);
              setPreview(null);
            }}
          >
            Back to edit
          </Button>
        </div>
        {correct && <small className="order-muted">Sends a second email. The first one stays on this order.</small>}
      </>
    );

  return (
    <>
      <StepHeading key="edit" focus={moveFocus || returned}>
        {correct ? 'Correct shipping details' : 'Mark shipped'}
      </StepHeading>
      <div className="order-dispatch-carrier" data-dispatch-carrier>
        <div className="order-field">
          <span className="order-field__label" id="locker-used-label">
            Locker used
          </span>
          {editingLocker && lockerEntry === 'map' ? (
            <StaffLockerMap
              onSelect={(locker) => {
                setError('');
                setLockerName(locker.name);
                setLockerId(locker.lockerId);
                setEditingLocker(false);
              }}
              onUnavailable={() => setLockerEntry('manual')}
            />
          ) : editingLocker ? (
            <div className="order-field__pair" role="group" aria-labelledby="locker-used-label">
              <p className="order-muted">BOX NOW&apos;s map is not available. Enter the locker by hand.</p>
              <label>
                Locker name
                <input
                  value={lockerName}
                  disabled={busy}
                  maxLength={200}
                  onChange={(event) => {
                    setError('');
                    setLockerName(event.target.value);
                  }}
                />
              </label>
              <label>
                Locker ID
                <input
                  value={lockerId}
                  inputMode="numeric"
                  disabled={busy}
                  maxLength={32}
                  onChange={(event) => {
                    setError('');
                    setLockerId(event.target.value.replace(/\D/g, ''));
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="order-locker-used">
              <span>
                {lockerName} <code>{lockerId}</code>
              </span>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setLockerEntry('map');
                  setEditingLocker(true);
                }}
              >
                Change
              </Button>
            </div>
          )}
          <small className="order-muted">
            {customerLocker
              ? `Customer chose: ${customerLocker.name} ${customerLocker.lockerId}`
              : 'No locker chosen at checkout. Choose the locker agreed with the customer.'}
          </small>
        </div>
        {sendsEmail && lockerChanged && (
          <div className="order-field">
            <label className="order-field__label" htmlFor="locker-change-reason">
              Why a different locker?
            </label>
            <select
              id="locker-change-reason"
              value={lockerChangeReason}
              disabled={busy}
              aria-describedby="locker-change-help"
              onChange={(event) => setLockerChangeReason(event.target.value === 'other' ? 'other' : 'locker_full')}
            >
              <option value="locker_full">The chosen locker was full</option>
              <option value="other">Another reason</option>
            </select>
            <small id="locker-change-help" className="order-muted">
              The email explains the change.
            </small>
          </div>
        )}
        {parcelNumbers.map((value, index) => (
          <div className="order-field" key={index}>
            <label className="order-field__label" htmlFor={`parcel-number-${index}`}>
              {parcelNumbers.length > 1 ? `Parcel ${index + 1} number` : 'BOX NOW parcel number'}
            </label>
            <input
              id={`parcel-number-${index}`}
              className="order-parcel-input"
              value={value}
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              disabled={busy}
              aria-describedby={`parcel-number-${index}-count parcel-number-help`}
              aria-invalid={value !== '' && !PARCEL_NUMBER.test(value)}
              onChange={(event) => {
                setError('');
                // Only digits: a pasted number with spaces or dashes keeps its digits.
                const digits = event.target.value.replace(/\D/g, '').slice(0, 10);
                setParcelNumbers((current) => current.map((item, at) => (at === index ? digits : item)));
              }}
            />
            <small id={`parcel-number-${index}-count`} className="order-muted" aria-live="polite">
              {value === '' ? '10 digits' : value.length === 10 ? '10 digits ✓' : `${value.length} of 10 digits`}
            </small>
          </div>
        ))}
        {parcelNumbers.length < MAX_PARCELS && (
          <Button
            variant="ghost"
            className="justify-self-start"
            disabled={busy}
            onClick={() => setParcelNumbers((current) => [...current, ''])}
          >
            + Add parcel
          </Button>
        )}
        <small id="parcel-number-help" className="order-muted">
          The 10-digit number from BOX NOW&apos;s email, the one that opens the locker door. Adds a tracking link to the
          shipping email. Leave it empty to send the email without tracking.
        </small>
        {firstValidNumber && (
          <a
            className="order-dispatch-check"
            href={boxNowTrackingUrl(firstValidNumber)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Check the number on BOX NOW ↗
          </a>
        )}
        {sendsEmail && (
          <div className="order-field">
            <label className="order-field__label" htmlFor="shipping-note">
              Note to the customer (optional)
            </label>
            <textarea
              id="shipping-note"
              value={note}
              maxLength={500}
              disabled={busy}
              onChange={(event) => {
                setError('');
                setNote(event.target.value);
              }}
            />
          </div>
        )}
      </div>
      {emailChoice?.(busy)}
      {errorText}
      <div className="order-dispatch-actions">
        <Button disabled={busy} aria-describedby="dispatch-email-help" onClick={() => void next()}>
          {sendsEmail ? <Mail aria-hidden="true" /> : <Truck aria-hidden="true" />}
          {sendsEmail ? (busy ? 'Preparing…' : 'Review email') : busy ? 'Saving…' : 'Mark shipped'}
        </Button>
        {onCancel && (
          <Button variant="ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {savedEmails}
    </>
  );
}

/** The Worker's `correctionState` rule: an unconfirmed correction only repeats while that cannot send it twice. */
function correctionState(order: InternalOrder): 'free' | 'wait' | 'retry' | 'retry_only' {
  const correction = correctionDelivery(order);
  if (correction?.status === 'pending') return 'wait';
  if (correction?.status !== 'needs_review' || !correction.needsReviewAt) return 'free';
  if (
    correction.safeReason === 'dispatch_undone' ||
    Date.parse(correction.needsReviewAt) < Date.parse(order.dispatch.updatedAt ?? '')
  )
    return 'free';
  const uncertain =
    correction.safeReason === 'provider_outcome_unknown' ||
    (correction.safeReason === 'delivery_window_expired' && correction.attemptCount > 1);
  if (!uncertain) return 'retry';
  return Date.now() - Date.parse(correction.createdAt) < 23 * 60 * 60 * 1000 ? 'retry_only' : 'free';
}

function shippingEmailSummary(order: InternalOrder): string {
  const delivery = shippingDelivery(order);
  const correction = correctionDelivery(order);
  const to = order.fulfillment.kind === 'current' ? order.fulfillment.shopperContact.email : 'the customer';
  if (!delivery)
    return order.dispatch.shippingEmailSuppressed ? 'Shipping email skipped.' : 'No shipping email recorded.';
  if (delivery.status === 'pending') return 'Shipping email not sent yet. It is tried again automatically.';
  if (delivery.status === 'needs_review')
    return 'The shipping email is not confirmed as sent. See Notifications below.';
  const sent = `Shipping email sent to ${to}, ${formatOrderTime(delivery.deliveredAt)}.`;
  if (!correction) return sent;
  return `${sent} ${
    correction.status === 'delivered'
      ? `Correction sent ${formatOrderTime(correction.deliveredAt)}.`
      : correction.status === 'pending'
        ? 'Correction not sent yet. It is tried again automatically.'
        : 'The last correction is not confirmed as sent. See Notifications below.'
  }`;
}

/** The saved emails of an order, read when staff ask for them. */
function useSavedEmails(order: InternalOrder, onList: DispatchActions['listShippingEmails']) {
  const [emails, setEmails] = useState<ShippingEmail[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const delivery = shippingDelivery(order);
  const label = `${delivery?.status === 'delivered' ? 'sent ' : ''}email${correctionDelivery(order) ? 's' : ''}`;

  async function toggle() {
    setError('');
    if (emails) return setEmails(null);
    setLoading(true);
    const result = await onList();
    setLoading(false);
    if (typeof result === 'string') setError(result);
    else setEmails(result.toReversed());
  }

  return {
    button: delivery && (
      <Button variant="outline" disabled={loading} aria-expanded={Boolean(emails)} onClick={() => void toggle()}>
        {loading ? 'Loading…' : `${emails ? 'Hide' : 'View'} ${label}`}
      </Button>
    ),
    panel: (
      <>
        {error && (
          <p className="order-field__error" role="alert">
            {error}
          </p>
        )}
        {emails && !emails.some(({ kind }) => kind === 'shopper_shipping') && (
          <p className="order-muted">
            The first shipping email was sent before Staff kept copies, so its text is not stored here.
          </p>
        )}
        {emails?.map((email) => (
          <ShippingEmailCard
            key={email.id}
            subject={email.subject}
            html={email.html}
            meta={`To ${email.recipient} · ${formatOrderTime(email.sentAt ?? email.createdAt)} · by ${email.createdBy}`}
            status={<OrderStatusLabel status={email.status === 'sent' ? 'delivered' : email.status} />}
          />
        ))}
      </>
    ),
  };
}

/** The recorded shipment, the exact emails sent for it, and the ways to correct it. */
function ShippedSummary({
  order,
  moveFocus,
  onList,
  onCorrect,
  onRetry,
  onUndo,
}: {
  order: InternalOrder;
  moveFocus: boolean;
  onList: DispatchActions['listShippingEmails'];
  onCorrect: () => void;
  onRetry: () => Promise<string | null>;
  onUndo: () => void;
}) {
  const { dispatch } = order;
  const customerLocker = chosenLocker(order);
  const saved = useSavedEmails(order, onList);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const correction = correctionState(order);

  async function retry() {
    setError('');
    setRetrying(true);
    const failure = await onRetry();
    setRetrying(false);
    if (failure) setError(failure);
  }

  return (
    <>
      <StepHeading focus={moveFocus}>Shipped</StepHeading>
      <dl className="order-dispatch-facts">
        <dt>Locker used</dt>
        <dd>{dispatch.lockerUsed ? `${dispatch.lockerUsed.name} ${dispatch.lockerUsed.lockerId}` : 'Not recorded'}</dd>
        {customerLocker && (
          <>
            <dt>Customer chose</dt>
            <dd>{`${customerLocker.name} ${customerLocker.lockerId}`}</dd>
          </>
        )}
        <dt>{dispatch.parcelNumbers.length > 1 ? 'Parcels' : 'Parcel'}</dt>
        <dd>{dispatch.parcelNumbers.join(', ') || 'Not recorded'}</dd>
      </dl>
      <div className="order-dispatch-actions">
        {saved.button}
        {shippingDelivery(order)?.status === 'delivered' && (correction === 'free' || correction === 'retry') && (
          <Button variant="outline" disabled={retrying} onClick={onCorrect}>
            Send correction
          </Button>
        )}
        {(correction === 'retry' || correction === 'retry_only') && (
          <Button variant="outline" disabled={retrying} onClick={() => void retry()}>
            {retrying ? 'Sending…' : 'Try the correction again'}
          </Button>
        )}
        <Button variant="ghost" onClick={onUndo}>
          Mark not shipped
        </Button>
      </div>
      <small className="order-muted">{shippingEmailSummary(order)}</small>
      {error && (
        <p className="order-field__error" role="alert">
          {error}
        </p>
      )}
      {saved.panel}
    </>
  );
}

export default function OrderDispatch({ order, actions }: { order: InternalOrder; actions: DispatchActions }) {
  const { dispatch } = order;
  /** The record this correction started from. A newer one ends the correction instead of being overwritten. */
  const [correctingFrom, setCorrectingFrom] = useState<string | null>(null);
  const [undo, setUndo] = useState<'closed' | 'confirm' | 'saving'>('closed');
  const [sendShippingEmail, setSendShippingEmail] = useState(true);
  const [message, setMessage] = useState('');
  const [moveFocus, setMoveFocus] = useState(false);
  const shipped = Boolean(dispatch.shippedAt);
  const correcting = correctingFrom !== null && correctingFrom === dispatch.updatedAt;
  const delivery = shippingDelivery(order);
  const suppressed = dispatch.shippingEmailSuppressed && !delivery;
  /** After an undo, staff can still read what the customer already received. */
  const earlier = useSavedEmails(order, actions.listShippingEmails);
  const canChooseEmail = !suppressed && !delivery;
  // An undone order whose email never left still sends it, with the details of the new mark.
  const sendsEmail = canChooseEmail ? sendShippingEmail : delivery?.status === 'pending';

  async function markShipped(facts: ShippingEmailFacts) {
    setMessage('');
    setMoveFocus(true);
    const error = await actions.setDispatch(true, !suppressed && (Boolean(delivery) || sendShippingEmail), facts);
    if (!error) setMessage(sendsEmail ? 'Marked shipped.' : 'Marked shipped without queuing a shipping email.');
    return error;
  }

  async function markNotShipped() {
    setMessage('');
    setCorrectingFrom(null);
    setMoveFocus(true);
    setUndo('saving');
    const error = await actions.setDispatch(false, true);
    setUndo('closed');
    setMessage(error ?? 'Marked not shipped.');
  }

  async function sendCorrection(facts: ShippingEmailFacts) {
    const error = await actions.correctShipping({ ...facts, expectedUpdatedAt: correctingFrom ?? '' });
    if (!error) {
      setCorrectingFrom(null);
      setMessage('Correction saved.');
    }
    return error;
  }

  return (
    <div className="order-dispatch">
      {shipped && correcting ? (
        <ShippingForm
          key="correct"
          mode="correct"
          order={order}
          moveFocus
          sendsEmail
          onPreview={actions.previewShippingEmail}
          onSubmit={sendCorrection}
          onCancel={() => setCorrectingFrom(null)}
        />
      ) : shipped ? (
        <ShippedSummary
          // A new record or email outcome closes the saved emails, so an old status never stays on screen.
          key={[dispatch.updatedAt, delivery?.status, correctionDelivery(order)?.status].join()}
          order={order}
          moveFocus={moveFocus}
          onList={actions.listShippingEmails}
          onCorrect={() => {
            setMessage('');
            setMoveFocus(true);
            setCorrectingFrom(dispatch.updatedAt);
          }}
          onRetry={async () => {
            const { lockerUsed, parcelNumbers, updatedAt } = dispatch;
            const error = await actions.correctShipping({
              ...(lockerUsed ? { lockerUsed } : {}),
              parcelNumbers,
              expectedUpdatedAt: updatedAt ?? '',
            });
            if (!error) setMessage('Correction queued again.');
            return error;
          }}
          onUndo={() => setUndo('confirm')}
        />
      ) : (
        <ShippingForm
          key="ship"
          mode="ship"
          order={order}
          moveFocus={moveFocus}
          sendsEmail={sendsEmail}
          emailChoice={(busy) => (
            <>
              {canChooseEmail && (
                <label className="order-dispatch-email">
                  <input
                    type="checkbox"
                    checked={sendShippingEmail}
                    disabled={busy}
                    aria-describedby="dispatch-email-help"
                    onChange={(event) => setSendShippingEmail(event.target.checked)}
                  />
                  Send shipping email
                </label>
              )}
              <small id="dispatch-email-help" className="order-muted">
                {suppressed
                  ? 'Shipping email was skipped. Marking shipped again will not send it.'
                  : delivery && !sendsEmail
                    ? 'Shipping email already recorded. Marking shipped again will not create another email.'
                    : sendsEmail
                      ? 'Next: check the email, then send.'
                      : 'No email is sent. Use this for an order that was already shipped.'}
              </small>
            </>
          )}
          savedEmails={
            <>
              {earlier.button && <div className="order-dispatch-actions">{earlier.button}</div>}
              {earlier.panel}
            </>
          }
          onPreview={actions.previewShippingEmail}
          onSubmit={markShipped}
        />
      )}
      <span role="status">
        {correctingFrom && !correcting
          ? 'This order changed while you corrected it. Check it here before you send another correction.'
          : message}
      </span>
      <AlertDialog
        open={undo !== 'closed'}
        onOpenChange={(open) => {
          if (undo !== 'saving') setUndo(open ? 'confirm' : 'closed');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark this order as not shipped?</AlertDialogTitle>
            <AlertDialogDescription>
              Use this only to correct a mistake. The order returns to the Not shipped list and another operator may
              ship it. A shipping email already sent cannot be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={undo === 'saving'}>Keep shipped</AlertDialogCancel>
            <AlertDialogAction
              disabled={undo === 'saving'}
              onClick={(event) => {
                event.preventDefault();
                void markNotShipped();
              }}
            >
              {undo === 'saving' ? 'Saving…' : 'Mark not shipped'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
