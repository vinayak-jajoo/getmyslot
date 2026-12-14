import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { LuX } from 'react-icons/lu';
import { createBooking } from './api.js';
import { durationOptions, fmtDate, fmtRange, fmtTime, remember, remembered, today, validateBooking } from './util.js';

const FIELDS = ['title', 'name', 'email', 'attendees'];

const Spinner = () => (
  <svg className="spinner" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="28 10" />
  </svg>
);

// A native modal <dialog>: the browser makes the page inert (focus stays inside) and
// Escape closes it. Every way of closing goes through the dialog's `close` event.
export default function BookingDrawer({
  room, date, start, minutes, initialAttendees, onMinutes, onClose, onBooked, onConflict,
}) {
  const ref = useRef(null);
  const downOnBackdrop = useRef(false);
  // False once this drawer is closed, so a reply that lands later can't act on a newer drawer.
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    if (!ref.current.open) { // StrictMode runs this twice
      ref.current.showModal();
      document.getElementById('f-title').focus();
    }
    return () => { isOpen.current = false; };
  }, []);
  const close = () => ref.current.close();

  const [values, setValues] = useState(() => {
    const me = remembered();
    return { title: '', name: me.name, email: me.email, attendees: String(initialAttendees ?? 1) };
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [conflict, setConflict] = useState(null); // the 409 body
  const [sending, setSending] = useState(false);
  const [typed, setTyped] = useState({}); // fields the person has changed

  const change = (field) => (e) => {
    const next = { ...values, [field]: e.target.value };
    setValues(next);
    setTyped((t) => (t[field] ? t : { ...t, [field]: true }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: validateBooking(next, room)[field] }));
  };
  // On blur, but not for a field nobody has typed in yet (focus starts in Title).
  const check = (field) => () => {
    if (typed[field] || errors[field]) setErrors((er) => ({ ...er, [field]: validateBooking(values, room)[field] }));
  };
  // Show the messages, then move focus to the first bad field so its message is read out.
  const showErrors = (found) => {
    flushSync(() => setErrors(found));
    const firstBad = FIELDS.find((f) => found[f]);
    if (firstBad) document.getElementById(`f-${firstBad}`).focus();
    return Boolean(firstBad);
  };

  async function book(bookStart) {
    if (showErrors(validateBooking(values, room))) return;
    setSending(true);
    setFormError(null);
    setConflict(null);
    try {
      const booking = await createBooking({
        resourceId: room._id,
        date,
        start: bookStart,
        end: bookStart + minutes,
        title: values.title.trim(),
        name: values.name.trim(),
        email: values.email.trim(),
        attendees: Number(values.attendees),
      });
      remember({ name: booking.name, email: booking.email });
      onBooked(booking, isOpen.current);
    } catch (err) {
      if (!isOpen.current) return;
      setSending(false);
      if (err.status === 409) {
        setConflict(err);
        onConflict();
      } else if (err.status === 400) {
        const { title, name, email, attendees, ...rest } = err.details;
        showErrors({ title, name, email, attendees });
        const other = Object.values(rest);
        if (other.length) setFormError(other.join('. '));
        else if (!title && !name && !email && !attendees) setFormError(err.error);
      } else {
        setFormError(err.error);
      }
    }
  }

  const field = (name, label, props, hint) => (
    <div className="field">
      <label className="label" htmlFor={`f-${name}`}>{label}</label>
      <input
        id={`f-${name}`}
        name={name}
        value={values[name]}
        onChange={change(name)}
        onBlur={check(name)}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={[hint && `h-${name}`, errors[name] && `e-${name}`].filter(Boolean).join(' ') || undefined}
        {...props}
      />
      {hint && <p className="field-hint" id={`h-${name}`}>{hint}</p>}
      {errors[name] && <p className="field-error" id={`e-${name}`}>{errors[name]}</p>}
    </div>
  );

  const c = conflict?.conflict;
  // After a 409 refresh the chosen duration can be taken too; then its chip is disabled, so is Book.
  const options = durationOptions(room, start);
  const chosenTaken = Boolean(options.find((o) => o.minutes === minutes)?.reason);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="drawer-title"
      onClose={() => {
        isOpen.current = false;
        onClose();
      }}
      onMouseDown={(e) => { downOnBackdrop.current = e.target === ref.current; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === ref.current) close(); }}
    >
      <form
        className="drawer-body"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          book(start);
        }}
      >
        <div className="drawer-head">
          <h2 id="drawer-title">New booking</h2>
          <button type="button" className="btn btn-icon" aria-label="Close" onClick={close}>
            <LuX size={16} aria-hidden="true" />
          </button>
        </div>

        <dl className="facts">
          <dt className="label">Room</dt>
          <dd>{room.name}</dd>
          <dt className="label">Date</dt>
          <dd className="mono">{fmtDate(date)}</dd>
          <dt className="label">Start</dt>
          <dd className="mono">{fmtTime(start)}</dd>
        </dl>

        <fieldset className="chips">
          <legend className="label">Duration</legend>
          {options.map((o) => (
            <label key={o.minutes} className="chip" title={o.reason ?? fmtRange(start, o.end)}>
              <input
                type="radio"
                name="duration"
                value={o.minutes}
                checked={minutes === o.minutes}
                disabled={Boolean(o.reason)}
                onChange={() => {
                  setConflict(null);
                  onMinutes(o.minutes);
                }}
              />
              <span className="mono">{o.label}</span>
              {o.reason && <span className="sr-only">, unavailable: {o.reason}</span>}
            </label>
          ))}
        </fieldset>

        {field('title', 'Purpose', { autoComplete: 'off' })}
        {field('name', 'Booked by', { autoComplete: 'name' }, 'Your name, team or club')}
        {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
        {field('attendees', `Attendees · max ${room.capacity}`, {
          type: 'number', min: 1, max: room.capacity, step: 1, inputMode: 'numeric',
        })}

        {conflict && (
          <div className="conflict" role="alert">
            <p>
              {c ? <>Taken: {c.title} · {c.name} <span className="mono">{fmtRange(c.start, c.end)}</span></> : 'Slot changed. Try again.'}
            </p>
            {conflict.nextAvailable == null ? (
              <p>{date === today() ? 'No more free slots today' : 'No more free slots that day'}</p>
            ) : (
              <button type="button" className="btn btn-primary" disabled={sending} onClick={() => book(conflict.nextAvailable)}>
                Book <span className="mono">{fmtTime(conflict.nextAvailable)}</span> instead
              </button>
            )}
          </div>
        )}
        {formError && <p className="form-error" role="alert">{formError}</p>}

        <div className="drawer-foot">
          <button type="submit" className={conflict ? 'btn' : 'btn btn-primary'} disabled={sending || chosenTaken}>
            {sending ? <><Spinner /> Booking…</> : <>Book <span className="mono">{fmtRange(start, start + minutes)}</span></>}
          </button>
        </div>
      </form>
    </dialog>
  );
}
