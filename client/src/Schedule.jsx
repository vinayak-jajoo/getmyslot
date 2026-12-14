import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import { getSchedule } from './api.js';
import BookingDrawer from './BookingDrawer.jsx';
import {
  SLOT, addDays, durationOptions, fmtDate, fmtRange, fmtTime, gridRange, isDate, minuteOfDay, rowCells, today,
} from './util.js';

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
  const dateInput = useRef(null);
  useEffect(() => {
    setDrawer(null);
    if (dateInput.current) dateInput.current.value = date;
  }, [date]);

  // The cell that opened the drawer is gone once booked: once the refreshed grid shows the
  // new booking, focus it and highlight it for 1.6 s.
  useEffect(() => {
    const el = highlight && document.getElementById(`booking-${highlight}`);
    if (!el) return;
    el.focus();
    const timer = setTimeout(() => setHighlight(null), 1600);
    return () => clearTimeout(timer);
  }, [highlight, data]);

  const openDrawer = (room, start, el) => {
    opener.current = el;
    setDrawer({ roomId: room._id, start, minutes: durationOptions(room, start)[1].reason ? 30 : 60 });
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
    const slots = [];
    for (let m = range.start; m < range.end; m += SLOT) slots.push(m);
    const sel = drawer && { roomId: drawer.roomId, start: drawer.start, end: drawer.start + drawer.minutes };

    body = (
      <>
        {date < today(now) && <p className="note">Past date. Nothing can be booked.</p>}
        <div className="grid-scroll">
          <div className="grid-inner">
            <table className="grid" style={{ '--cols': slots.length }}>
              <caption className="sr-only">Rooms on {fmtDate(date)}</caption>
              <thead>
                <tr>
                  <th scope="col" className="room-col label">Room</th>
                  {slots.map((m) => (
                    <th key={m} scope="col" className={`time${m % 60 ? ' half' : ''}${endsOnHour(m, 1) ? ' hour-end' : ''}`}>
                      <time className="mono">{fmtTime(m)}</time>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rooms.map((room) => (
                  <tr key={room._id}>
                    <th scope="row" className="room-col" id={`room-${room._id}`} tabIndex={-1}>
                      <span className="room-name">{room.name}</span>
                      <span className="room-meta label">{room.type} · <span className="mono">seats {room.capacity}</span></span>
                    </th>
                    {rowCells(room, range, date, now).map((cell) => {
                      const hourEnd = endsOnHour(cell.start, cell.span) ? ' hour-end' : '';
                      if (cell.kind === 'booked') {
                        const b = cell.booking;
                        return (
                          <td
                            key={cell.start}
                            id={`booking-${b.id}`}
                            tabIndex={-1}
                            colSpan={cell.span}
                            className={`cell booked${hourEnd}${highlight === b.id ? ' highlight' : ''}`}
                            title={`${b.title} · ${fmtRange(b.start, b.end)} · ${b.name}`}
                          >
                            <span className="b-title">{b.title}</span>
                            <time className="mono">{fmtRange(b.start, b.end)}</time>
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
                      return (
                        <td key={cell.start} className={`cell free${hourEnd}${selected ? ' selected' : ''}`}>
                          <button
                            type="button"
                            className="slot"
                            aria-label={`Book ${room.name} at ${fmtTime(cell.start)}`}
                            onClick={(e) => openDrawer(room, cell.start, e.currentTarget)}
                          >
                            <span className="mono" aria-hidden="true">+ {fmtTime(cell.start)}</span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {isToday && nowMin >= range.start && nowMin <= range.end && (
              <div className="now-line" style={{ '--at': (nowMin - range.start) / SLOT }} aria-hidden="true" />
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1 className="mono">{fmtDate(date)}</h1>
        <div className="datebar">
          <button type="button" className="btn" onClick={() => setDate(addDays(date, -1))}>Previous day</button>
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
          <button type="button" className="btn" onClick={() => setDate(addDays(date, 1))}>Next day</button>
          <button type="button" className="btn" onClick={() => setDate(today())} disabled={isToday}>Today</button>
        </div>
      </div>
      {/* Always rendered, so screen readers announce when its text changes. Errors use role=alert. */}
      <p className="sr-only" role="status">
        {loading ? 'Loading schedule' : !data.error && `Schedule for ${fmtDate(date)} loaded`}
      </p>
      {body}
      {drawerRoom && (
        <BookingDrawer
          room={drawerRoom}
          date={date}
          start={drawer.start}
          minutes={drawer.minutes}
          onMinutes={(minutes) => setDrawer((d) => ({ ...d, minutes }))}
          onClose={closeDrawer}
          onBooked={(booking, stillOpen) => onBooked(drawerRoom, booking, stillOpen)}
          onConflict={refresh}
        />
      )}
    </>
  );
}
