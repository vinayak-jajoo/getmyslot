import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import {
  LuChevronLeft, LuChevronRight, LuCircleCheck, LuClock, LuSearch, LuUser, LuUsers, LuX,
} from 'react-icons/lu';
import { getSchedule } from './api.js';
import BookingDrawer from './BookingDrawer.jsx';
import WeekStrip from './WeekStrip.jsx';
import {
  DURATIONS, SLOT, addDays, daySummary, defaultMinutes, durationLabel, findSlots, fmtDate, fmtLongDate, fmtRange, fmtTime,
  fmtWeekday, gridRange, isDate, minuteOfDay, people, roomStatus, rowCells, today,
} from './util.js';

const icon = { size: 16, 'aria-hidden': true };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Today's row header line: "Free now · until 13:00", "In use · free at 11:00", "Closed now".
function RoomStatus({ room, nowMin }) {
  const s = roomStatus(room, nowMin);
  return (
    <span className="room-status">
      {s.kind === 'free' && <><LuCircleCheck {...icon} />Free now · until <span className="mono">{fmtTime(s.until)}</span></>}
      {s.kind === 'busy' && (
        <>
          <LuClock {...icon} />
          {s.freeAt == null ? 'In use until closing' : <>In use · free at <span className="mono">{fmtTime(s.freeAt)}</span></>}
        </>
      )}
      {s.kind === 'closed' && 'Closed now'}
    </span>
  );
}

// Re-render every 15 s so past cells and the now line keep up with the clock.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const endsOnHour = (start, span) => (start + span * SLOT) % 60 === 0;

export default function Schedule() {
  const { notify } = useOutletContext();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const date = isDate(params.get('date')) ? params.get('date') : today(now);
  const setDate = (d) => setParams(d === today() ? {} : { date: d });

  // `data.date` is the date the rooms belong to; while it differs from `date`, show the skeleton.
  const [data, setData] = useState({ date: null, rooms: [], error: null });
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  useEffect(() => {
    let live = true;
    getSchedule(date).then(
      (rooms) => live && setData({ date, rooms, error: null }),
      // A failed refresh keeps the rooms it had, so an open drawer is not torn down.
      (err) => live && setData((d) => ({ date, rooms: d.date === date ? d.rooms : [], error: err.error })),
    );
    return () => { live = false; };
  }, [date, version]);

  const [drawer, setDrawer] = useState(null); // { roomId, start, minutes }
  const opener = useRef(null);
  const [highlight, setHighlight] = useState(null); // id of the booking just made

  // A date change (e.g. the browser's Back button) closes the drawer for good,
  // and the date box follows changes made by the buttons and history.
  // Booking details popover: one at a time, placed from the block's on-screen box.
  // It can be hovered (short delay before hiding); Escape, blur, scroll and resize hide it.
  const [tip, setTip] = useState(null); // { booking, left, top | bottom }
  const hideTimer = useRef(null);
  // Hover/focus preview of what clicking a free cell would book: { roomId, start, end }.
  const [ghost, setGhost] = useState(null);

  const dateInput = useRef(null);
  useEffect(() => {
    setDrawer(null);
    setTip(null);
    setGhost(null);
    if (dateInput.current) dateInput.current.value = date;
  }, [date]);

  const showTip = (booking, el) => {
    clearTimeout(hideTimer.current);
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 248));
    // 200px covers a 100-character title wrapping to 4 lines.
    const fitsBelow = r.bottom + 200 <= window.innerHeight;
    setTip({ booking, left, ...(fitsBelow ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }) });
  };
  const hideTip = () => {
    clearTimeout(hideTimer.current);
    setTip(null);
  };
  const hideTipSoon = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setTip(null), 150);
  };
  useEffect(() => {
    if (!tip) return;
    const close = () => setTip(null);
    // Escape anywhere, so a hover-opened popover can be dismissed without moving focus (WCAG 1.4.13).
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('scroll', close, true); // capture: also the grid's own scrolling
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [tip]);

  // The cell that opened the drawer is gone once booked: once the refreshed grid shows the
  // new booking, focus it and highlight it for 1.6 s.
  useEffect(() => {
    const el = highlight && document.getElementById(`booking-${highlight}`);
    if (!el) return;
    el.focus();
    const timer = setTimeout(() => setHighlight(null), 1600);
    return () => clearTimeout(timer);
  }, [highlight, data]);

  // Find a slot: kept across day changes so the same search can be tried on another day.
  const [finder, setFinder] = useState({ attendees: '', minutes: null });
  const findAttendees = /^\d+$/.test(finder.attendees.trim()) && Number(finder.attendees) > 0
    ? Number(finder.attendees) : null;

  // Prefilled from the finder when it is set: its duration where that fits, and its attendees.
  const preview = (room, start) =>
    setGhost({ roomId: room._id, start, end: start + defaultMinutes(room, start, finder.minutes) });
  const openDrawer = (room, start, el) => {
    opener.current = el;
    setGhost(null); // the page goes inert, so no mouseleave will clear it
    setDrawer({
      roomId: room._id,
      start,
      minutes: defaultMinutes(room, start, finder.minutes),
      attendees: findAttendees != null && findAttendees <= room.capacity ? findAttendees : null,
    });
  };
  const closeDrawer = () => {
    const roomId = drawer?.roomId;
    setDrawer(null);
    // After a 409 refresh the opening cell may have become a booking: fall back to the row.
    if (opener.current?.isConnected) opener.current.focus();
    else document.getElementById(`room-${roomId}`)?.focus();
  };
  // `stillOpen` is false when the drawer was closed while the request was in flight:
  // the booking still happened, but a drawer opened since then must stay open.
  const onBooked = (room, booking, stillOpen) => {
    if (stillOpen) setDrawer(null);
    notify(`Booked ${room.name} · ${fmtRange(booking.start, booking.end)}`);
    setHighlight(booking.id);
    refresh();
  };

  const loading = data.date !== date;
  const rooms = loading ? [] : data.rooms;
  const drawerRoom = drawer && rooms.find((r) => r._id === drawer.roomId);
  const isToday = date === today(now);
  const nowMin = minuteOfDay(now);
  const ready = !loading && !data.error && rooms.length > 0;
  // A search is active once attendees or a duration is set. With attendees only, any free
  // cell in a big-enough room fits (at least 30 minutes); free cells that don't fit get a wash.
  const searching = ready && (finder.minutes != null || findAttendees != null);
  const slots = searching ? findSlots(rooms, date, now, finder.minutes ?? SLOT, findAttendees) : [];
  const fits = new Set(slots.map((s) => `${s.room._id}:${s.start}`));
  const matches = finder.minutes ? slots : [];
  const shown = matches.slice(0, 3);

  let findText = '';
  if (searching && !finder.minutes) findText = 'Pick a duration to see where it fits';
  else if (searching) findText = matches.length ? count(matches.length, 'slot fits', 'slots fit') : 'No slot fits on this day';
  // Read out with the first match, since the buttons themselves aren't announced.
  const findSpoken = shown.length ? `${findText}. First: ${shown[0].room.name} ${fmtTime(shown[0].start)}` : findText;

  let body;
  if (loading) {
    body = (
      <div className="skeleton" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton-row"><span /><span /></div>)}
      </div>
    );
  } else if (data.error) {
    body = (
      <div className="banner" role="alert">
        <p>Schedule not loaded: {data.error}</p>
        <button type="button" className="btn" onClick={() => { setData((d) => ({ ...d, date: null })); refresh(); }}>
          Retry
        </button>
      </div>
    );
  } else if (rooms.length === 0) {
    body = (
      <div className="empty">
        <p>No rooms yet.</p>
        <p>Run <code>npm run seed</code> in /server to add the sample rooms.</p>
      </div>
    );
  } else {
    const range = gridRange(rooms);
    const columns = [];
    for (let m = range.start; m < range.end; m += SLOT) columns.push(m);
    const sel = drawer && { roomId: drawer.roomId, start: drawer.start, end: drawer.start + drawer.minutes };
    const summary = daySummary(rooms, date, now);

    body = (
      <>
        {date < today(now) && <p className="note">Past date. Nothing can be booked.</p>}
        <div className="grid-scroll">
          <div className="grid-inner">
            <table className="grid" style={{ '--cols': columns.length }}>
              <caption className="sr-only">Rooms on {fmtDate(date)}</caption>
              <thead>
                <tr>
                  <th scope="col" className="room-col label">Room</th>
                  {columns.map((m) => (
                    <th key={m} scope="col" className={`time${m % 60 ? ' half' : ''}${endsOnHour(m, 1) ? ' hour-end' : ''}`}>
                      <time className="mono">{fmtTime(m)}</time>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rooms.map((room) => {
                  const tooSmall = findAttendees != null && room.capacity < findAttendees;
                  const cells = rowCells(room, range, date, now);
                  // A ghost whose start cell has since turned past (clock tick) is dropped.
                  const ghostHere = ghost && ghost.roomId === room._id
                    && cells.some((c) => c.kind === 'free' && c.start === ghost.start) ? ghost : null;
                  return (
                  <tr key={room._id} className={tooSmall ? 'too-small' : undefined}>
                    <th scope="row" className="room-col" id={`room-${room._id}`} tabIndex={-1}>
                      <span className="room-name">{room.name}</span>
                      <span className="room-meta">
                        {count(room.capacity, 'seat', 'seats')} · {room.type === 'lab' ? 'Lab' : 'Room'}
                      </span>
                      {/* While find-a-slot is active, "too small" takes the status line. */}
                      {tooSmall
                        ? <span className="too-tag">Too small for {findAttendees}</span>
                        : isToday && <RoomStatus room={room} nowMin={nowMin} />}
                    </th>
                    {cells.map((cell) => {
                      const hourEnd = endsOnHour(cell.start, cell.span) ? ' hour-end' : '';
                      if (cell.kind === 'booked') {
                        const b = cell.booking;
                        return (
                          <td
                            key={cell.start}
                            id={`booking-${b.id}`}
                            tabIndex={0}
                            colSpan={cell.span}
                            className={`cell booked${hourEnd}${highlight === b.id ? ' highlight' : ''}`}
                            onMouseEnter={(e) => showTip(b, e.currentTarget)}
                            onMouseLeave={hideTipSoon}
                            onFocus={(e) => {
                              // Focus may scroll the grid; the scroll event fires before the next frame,
                              // so placing the popover then keeps it open and measures the scrolled box.
                              const el = e.currentTarget;
                              requestAnimationFrame(() => el.isConnected && el === document.activeElement && showTip(b, el));
                            }}
                            onBlur={hideTip}
                          >
                            <span className="b-title">{b.title} · {b.name}</span>
                            <time className="mono">{fmtRange(b.start, b.end)}</time>
                            <span className="b-meta">{people(b.attendees)}</span>
                          </td>
                        );
                      }
                      if (cell.kind !== 'free') {
                        return (
                          <td key={cell.start} className={`cell ${cell.kind}${hourEnd}`}>
                            <span className="sr-only">{cell.kind === 'past' ? 'Past' : 'Closed'}</span>
                          </td>
                        );
                      }
                      const selected = sel && sel.roomId === room._id && cell.start >= sel.start && cell.start < sel.end;
                      const fit = fits.has(`${room._id}:${cell.start}`);
                      const inGhost = ghostHere && cell.start >= ghostHere.start && cell.start < ghostHere.end;
                      const ghostFirst = inGhost && cell.start === ghostHere.start;
                      const noFit = searching && !fit; // the selection and the hover preview win over its wash
                      // The range only fits as text when the preview spans more than one cell.
                      const text = ghostFirst && ghostHere.end - ghostHere.start > SLOT
                        ? fmtRange(ghostHere.start, ghostHere.end) : fmtTime(cell.start);
                      return (
                        <td
                          key={cell.start}
                          className={`cell free${hourEnd}${selected ? ' selected' : ''}`
                            + `${noFit && !selected && !inGhost ? ' no-fit' : ''}`
                            + `${inGhost ? ' ghost' : ''}${ghostFirst ? ' ghost-first' : ''}`}
                        >
                          <button
                            type="button"
                            className="slot"
                            aria-label={`Book ${room.name} at ${fmtTime(cell.start)}`
                              + `${fit && finder.minutes ? `, ${durationLabel(finder.minutes)} fits` : ''}${noFit ? ', does not fit' : ''}`}
                            onClick={(e) => openDrawer(room, cell.start, e.currentTarget)}
                            onMouseEnter={() => preview(room, cell.start)}
                            onMouseLeave={() => setGhost(null)}
                            onFocus={() => preview(room, cell.start)}
                            onBlur={() => setGhost(null)}
                          >
                            <span className="mono" aria-hidden="true">+ {text}</span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                  );
                })}
              </tbody>
            </table>
            {isToday && nowMin >= range.start && nowMin <= range.end && (
              <div className="now-line" style={{ '--at': (nowMin - range.start) / SLOT }} aria-hidden="true" />
            )}
          </div>
        </div>
        <div className="day-foot">
          <p className="mono">
            {count(summary.rooms, 'room', 'rooms')} · {count(summary.bookings, 'booking', 'bookings')}
            {' · '}{count(summary.freeHours, 'free hour', 'free hours')}
          </p>
          {/* Samples use the grid's own cell classes. */}
          <ul className="legend" aria-label="Legend">
            <li><span className="swatch" aria-hidden="true" />Free</li>
            <li><span className="swatch booked" aria-hidden="true" />Booked</li>
            <li><span className="swatch past" aria-hidden="true" />Past</li>
            <li><span className="swatch closed" aria-hidden="true" />Closed</li>
            <li><span className="swatch now" aria-hidden="true" />Now</li>
          </ul>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{fmtWeekday(date)}</h1>
          <p className="mono date-sub">{fmtLongDate(date)}</p>
        </div>
        <div className="datebar">
          <button type="button" className="btn btn-icon" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
            <LuChevronLeft size={16} aria-hidden="true" />
          </button>
          <label className="sr-only" htmlFor="date">Date</label>
          {/* Uncontrolled: typing a year passes through values like 0002-12-14, which a
              controlled input would snap back mid-typing. */}
          <input
            ref={dateInput}
            id="date"
            type="date"
            className="date-input mono"
            defaultValue={date}
            onChange={(e) => isDate(e.target.value) && setDate(e.target.value)}
            onBlur={(e) => { e.target.value = date; }}
          />
          <button type="button" className="btn btn-icon" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}>
            <LuChevronRight size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn"
            disabled={isToday}
            onClick={() => {
              setDate(today());
              dateInput.current.focus(); // the button disables itself; keep focus in the date bar
            }}
          >
            Today
          </button>
        </div>
      </div>
      <WeekStrip date={date} todayDate={today(now)} version={version} onSelect={setDate} />

      <form className="finder" role="search" aria-label="Find a slot" onSubmit={(e) => e.preventDefault()}>
        <span className="finder-title with-icon"><LuSearch {...icon} />Find a slot</span>
        <div className="finder-field">
          <label className="label" htmlFor="find-attendees">Attendees</label>
          <input
            id="find-attendees"
            className="mono"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={finder.attendees}
            onChange={(e) => setFinder((f) => ({ ...f, attendees: e.target.value }))}
          />
        </div>
        <fieldset className="chips">
          <legend className="label">Duration</legend>
          {DURATIONS.map((m) => (
            <label key={m} className="chip">
              <input
                type="radio"
                name="find-duration"
                checked={finder.minutes === m}
                onChange={() => setFinder((f) => ({ ...f, minutes: m }))}
              />
              <span className="mono">{durationLabel(m)}</span>
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          className="btn"
          disabled={!finder.attendees && !finder.minutes}
          onClick={() => {
            setFinder({ attendees: '', minutes: null });
            document.getElementById('find-attendees').focus(); // Clear disables itself
          }}
        >
          <LuX {...icon} />Clear
        </button>
      </form>
      {/* Always rendered (and takes no space) so changes are announced. */}
      <p className="sr-only" aria-live="polite">{findSpoken}</p>
      {searching && (
        <div className="finder-result">
          <p aria-hidden="true">{findText}</p>
          {shown.length > 0 && (
            <div className="finder-matches">
              {shown.map((s) => (
                <button
                  key={`${s.room._id}:${s.start}`}
                  type="button"
                  className="btn"
                  onClick={(e) => openDrawer(s.room, s.start, e.currentTarget)}
                >
                  {s.room.name} <span className="mono">{fmtTime(s.start)}</span>
                </button>
              ))}
              {matches.length > 3 && <span className="finder-more">+{matches.length - 3} more</span>}
            </div>
          )}
        </div>
      )}
      {/* Always rendered, so screen readers announce when its text changes. Errors use role=alert. */}
      <p className="sr-only" role="status">
        {loading ? 'Loading schedule' : !data.error && `Schedule for ${fmtDate(date)} loaded`}
      </p>
      {body}
      {/* Visual only: the block's own text already carries every detail for screen readers. */}
      {tip && (
        <div
          className="popover"
          aria-hidden="true"
          style={{ left: tip.left, top: tip.top, bottom: tip.bottom }}
          onMouseEnter={() => clearTimeout(hideTimer.current)}
          onMouseLeave={hideTipSoon}
        >
          <p className="pop-title">{tip.booking.title}</p>
          <p><LuClock {...icon} /><span className="mono">{fmtRange(tip.booking.start, tip.booking.end)}</span></p>
          <p><LuUser {...icon} />{tip.booking.name}</p>
          <p><LuUsers {...icon} /><span>{people(tip.booking.attendees)}</span></p>
        </div>
      )}
      {drawerRoom && (
        <BookingDrawer
          room={drawerRoom}
          date={date}
          start={drawer.start}
          minutes={drawer.minutes}
          initialAttendees={drawer.attendees}
          onMinutes={(minutes) => setDrawer((d) => ({ ...d, minutes }))}
          onClose={closeDrawer}
          onBooked={(booking, stillOpen) => onBooked(drawerRoom, booking, stillOpen)}
          onConflict={refresh}
        />
      )}
    </>
  );
}
