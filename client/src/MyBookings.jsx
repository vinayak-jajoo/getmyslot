import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { LuCalendarX } from 'react-icons/lu';
import { cancelBooking, getMyBookings } from './api.js';
import { fmtDate, fmtRange, people, remember, remembered } from './util.js';

// Bookings arrive sorted by date then start; group consecutive ones by date.
function byDate(bookings) {
  const groups = [];
  for (const b of bookings) {
    const last = groups.at(-1);
    if (last?.date === b.date) last.items.push(b);
    else groups.push({ date: b.date, items: [b] });
  }
  return groups;
}

export default function MyBookings() {
  const { notify } = useOutletContext();
  const [email, setEmail] = useState(() => remembered().email);
  // status: idle | loading | invalid | error | done
  const [result, setResult] = useState({ status: 'idle' });
  const seq = useRef(0);

  async function load() {
    const value = email.trim();
    if (!value) return setResult({ status: 'invalid', error: 'Required' });
    const id = ++seq.current;
    setResult({ status: 'loading' });
    try {
      const bookings = await getMyBookings(value);
      if (id !== seq.current) return;
      remember({ email: value });
      setResult({ status: 'done', email: value, bookings });
    } catch (err) {
      if (id !== seq.current) return;
      setResult(err.status === 400
        ? { status: 'invalid', error: err.details.email ?? err.error }
        : { status: 'error', error: err.error });
    }
  }
  // Once on mount: look up the remembered email straight away.
  useEffect(() => {
    if (email) load();
  }, []);

  // Cancel confirmation: a native modal <dialog>.
  const dialog = useRef(null);
  const keep = useRef(null);
  const heading = useRef(null);
  const [confirming, setConfirming] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  useEffect(() => {
    if (!confirming || dialog.current.open) return;
    dialog.current.showModal();
    keep.current.focus();
  }, [confirming]);

  // Id of the booking being cancelled while its confirm is still open; null once it closes,
  // so a reply that lands later can't touch a confirm opened since.
  const pending = useRef(null);
  const openConfirm = (b) => {
    setCancelError(null);
    setCancelling(false);
    setConfirming(b);
  };
  const removeRow = (id) => setResult((r) => ({ ...r, bookings: r.bookings.filter((b) => b.id !== id) }));
  const finish = (id, message) => {
    removeRow(id);
    notify(message);
    if (pending.current !== id) return;
    dialog.current.close();
    heading.current.focus(); // the row and its Cancel button are about to disappear
  };
  async function confirmCancel() {
    const { id } = confirming;
    pending.current = id;
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelBooking(id, result.email);
      finish(id, 'Booking cancelled');
    } catch (err) {
      if (err.status === 404) finish(id, 'Booking already cancelled');
      else if (pending.current === id) setCancelError(err.error);
    } finally {
      if (pending.current === id) setCancelling(false);
    }
  }

  const invalid = result.status === 'invalid';
  return (
    <>
      <div className="page-head">
        <h1 ref={heading} tabIndex={-1}>My bookings</h1>
      </div>

      <form className="lookup" noValidate onSubmit={(e) => { e.preventDefault(); load(); }}>
        <div className="field">
          <label className="label" htmlFor="me-email">Email</label>
          <input
            id="me-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? 'me-email-error' : undefined}
          />
          {invalid && <p className="field-error" id="me-email-error">{result.error}</p>}
        </div>
        <button type="submit" className="btn" disabled={result.status === 'loading'}>Show bookings</button>
      </form>

      {/* Always rendered, so screen readers announce when its text changes. Errors use role=alert. */}
      <p className="sr-only" role="status">
        {result.status === 'loading' && 'Loading bookings'}
        {result.status === 'done' && `Bookings for ${result.email} loaded`}
      </p>
      {result.status === 'loading' && <p className="note" aria-hidden="true">Loading bookings…</p>}
      {result.status === 'error' && (
        <div className="banner" role="alert">
          <p>Bookings not loaded: {result.error}</p>
          <button type="button" className="btn" onClick={load}>Retry</button>
        </div>
      )}
      {result.status === 'done' && result.bookings.length === 0 && (
        <div className="empty">
          <p className="with-icon"><LuCalendarX size={16} aria-hidden="true" />No upcoming bookings</p>
          <p><Link to="/">Open the schedule</Link></p>
        </div>
      )}
      {result.status === 'done' && result.bookings.length > 0 && (
        <div className="list-wrap">
          <p className="note">Upcoming for {result.email}</p>
          {byDate(result.bookings).map((g) => (
            <table key={g.date} className="list">
              <caption><h2 className="mono">{fmtDate(g.date)}</h2></caption>
              <colgroup>
                <col className="c-time" /><col className="c-room" /><col /><col className="c-count" /><col className="c-act" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className="label">Time</th>
                  <th scope="col" className="label">Room</th>
                  <th scope="col" className="label">Purpose · Booked by</th>
                  <th scope="col" className="label">Attendees</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {g.items.map((b) => (
                  <tr key={b.id}>
                    <td className="mono">{fmtRange(b.start, b.end)}</td>
                    <td>{b.resourceName}</td>
                    <td>{b.title} · {b.name}</td>
                    <td>{people(b.attendees)}</td>
                    <td className="actions">
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Cancel ${b.resourceName} · ${fmtRange(b.start, b.end)} on ${fmtDate(b.date)}`}
                        onClick={() => openConfirm(b)}
                      >
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      )}

      <dialog
        ref={dialog}
        className="confirm"
        aria-labelledby="confirm-title"
        onClose={() => {
          pending.current = null;
          setConfirming(null);
        }}
      >
        <div className="confirm-body">
          <h2 id="confirm-title">Cancel booking</h2>
          {confirming && (
            <p>
              Cancel {confirming.resourceName} · <span className="mono">{fmtRange(confirming.start, confirming.end)}</span> on{' '}
              <span className="mono">{fmtDate(confirming.date)}</span>?
            </p>
          )}
          {cancelError && <p className="form-error" role="alert">{cancelError}</p>}
          <div className="confirm-actions">
            <button ref={keep} type="button" className="btn" onClick={() => dialog.current.close()}>Keep</button>
            <button type="button" className="btn btn-primary" disabled={cancelling} onClick={confirmCancel}>
              {cancelling ? 'Cancelling…' : 'Cancel booking'}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
