import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useOutletContext } from 'react-router';
import { createRoom, getRooms } from './api.js';
import { SLOT, fmtRange, fmtTime } from './util.js';

// The admin key lives for this browser tab only.
const KEY = 'getmyslot.adminKey';
const savedKey = () => {
  try { return sessionStorage.getItem(KEY) ?? ''; } catch { return ''; }
};
const saveKey = (k) => {
  try { sessionStorage.setItem(KEY, k); } catch { /* storage blocked: the key just isn't kept */ }
};

const MINUTES = Array.from({ length: 1440 / SLOT + 1 }, (_, i) => i * SLOT); // 00:00 … 24:00
const FIELDS = ['name', 'type', 'capacity', 'opens', 'closes', 'adminKey'];
// Server field names → form fields.
const FROM_SERVER = { name: 'name', type: 'type', capacity: 'capacity', openMinute: 'opens', closeMinute: 'closes' };
const empty = { name: '', type: 'room', capacity: '', opens: '540', closes: '1080' };

export default function Rooms() {
  const { notify } = useOutletContext();
  const [list, setList] = useState({ status: 'loading', rooms: [] });
  const load = () => getRooms().then(
    (rooms) => setList({ status: 'done', rooms }),
    (err) => setList((l) => ({ ...l, status: 'error', error: err.error })),
  );
  useEffect(() => { load(); }, []);

  const [values, setValues] = useState(() => ({ ...empty, adminKey: savedKey() }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [sending, setSending] = useState(false);
  const change = (field) => (e) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: null }));
  };

  const showErrors = (found) => {
    flushSync(() => setErrors(found));
    const firstBad = FIELDS.find((f) => found[f]);
    if (firstBad) document.getElementById(`r-${firstBad}`).focus();
  };

  async function submit(e) {
    e.preventDefault();
    if (!values.adminKey.trim()) return showErrors({ adminKey: 'Required' });
    setSending(true);
    setFormError(null);
    setErrors({});
    const key = values.adminKey.trim();
    saveKey(key);
    try {
      const room = await createRoom({
        name: values.name,
        type: values.type,
        capacity: values.capacity.trim() === '' ? undefined : Number(values.capacity),
        openMinute: Number(values.opens),
        closeMinute: Number(values.closes),
      }, key);
      notify('Room added');
      setValues((v) => ({ ...empty, adminKey: v.adminKey }));
      setList((l) => ({
        ...l,
        rooms: [...l.rooms, room].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
      }));
      document.getElementById('r-name').focus();
    } catch (err) {
      if (err.status === 401) showErrors({ adminKey: err.error });
      else if (err.status === 409) showErrors({ name: 'A room with this name already exists' });
      else if (err.status === 400 && Object.keys(err.details).some((k) => FROM_SERVER[k])) {
        showErrors(Object.fromEntries(Object.entries(err.details).map(([k, msg]) => [FROM_SERVER[k], msg])));
      } else setFormError(err.error);
    } finally {
      setSending(false);
    }
  }

  const described = (f) => (errors[f] ? { 'aria-invalid': true, 'aria-describedby': `re-${f}` } : {});
  const error = (f) => errors[f] && <p className="field-error" id={`re-${f}`}>{errors[f]}</p>;
  const timeSelect = (f, label, options) => (
    <div className="field">
      <label className="label" htmlFor={`r-${f}`}>{label}</label>
      <select id={`r-${f}`} className="mono" value={values[f]} onChange={change(f)} {...described(f)}>
        {options.map((m) => <option key={m} value={m}>{fmtTime(m)}</option>)}
      </select>
      {error(f)}
    </div>
  );

  return (
    <>
      <div className="page-head"><h1>Rooms</h1></div>

      {/* Always rendered, so screen readers announce when its text changes. Errors use role=alert. */}
      <p className="sr-only" role="status">{list.status === 'loading' ? 'Loading rooms' : ''}</p>
      {list.status === 'loading' && <p className="note" aria-hidden="true">Loading rooms…</p>}
      {list.status === 'error' && (
        <div className="banner" role="alert">
          <p>Rooms not loaded: {list.error}</p>
          <button type="button" className="btn" onClick={() => { setList((l) => ({ ...l, status: 'loading' })); load(); }}>
            Retry
          </button>
        </div>
      )}
      {list.status === 'done' && (
        list.rooms.length === 0 ? <p className="note">No rooms yet. Add the first one below.</p> : (
          <div className="list-wrap">
            <table className="list rooms-list">
              <caption className="sr-only">Rooms</caption>
              <thead>
                <tr>
                  <th scope="col" className="label">Name</th>
                  <th scope="col" className="label">Type</th>
                  <th scope="col" className="label">Capacity</th>
                  <th scope="col" className="label">Hours</th>
                </tr>
              </thead>
              <tbody>
                {list.rooms.map((r) => (
                  <tr key={r._id}>
                    <td>{r.name}</td>
                    <td>{r.type === 'lab' ? 'Lab' : 'Room'}</td>
                    <td>{r.capacity} {r.capacity === 1 ? 'seat' : 'seats'}</td>
                    <td className="mono">{fmtRange(r.openMinute, r.closeMinute)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      <form className="room-form" noValidate onSubmit={submit} aria-labelledby="add-room">
        <h2 id="add-room">Add room</h2>
        <div className="room-fields">
          <div className="field">
            <label className="label" htmlFor="r-name">Name</label>
            <input id="r-name" autoComplete="off" value={values.name} onChange={change('name')} {...described('name')} />
            {error('name')}
          </div>
          <div className="field">
            <label className="label" htmlFor="r-type">Type</label>
            <select id="r-type" value={values.type} onChange={change('type')} {...described('type')}>
              <option value="room">Room</option>
              <option value="lab">Lab</option>
            </select>
            {error('type')}
          </div>
          <div className="field">
            <label className="label" htmlFor="r-capacity">Capacity</label>
            <input
              id="r-capacity"
              className="mono"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={values.capacity}
              onChange={change('capacity')}
              {...described('capacity')}
            />
            {error('capacity')}
          </div>
          {timeSelect('opens', 'Opens', MINUTES.slice(0, -1))}
          {timeSelect('closes', 'Closes', MINUTES.slice(1))}
          <div className="field">
            <label className="label" htmlFor="r-adminKey">Admin key</label>
            <input
              id="r-adminKey"
              type="password"
              autoComplete="off"
              value={values.adminKey}
              onChange={change('adminKey')}
              {...described('adminKey')}
            />
            {error('adminKey')}
          </div>
        </div>
        {formError && <p className="form-error" role="alert">{formError}</p>}
        <div>
          <button type="submit" className="btn btn-primary" disabled={sending}>
            {sending ? 'Adding…' : 'Add room'}
          </button>
        </div>
      </form>
    </>
  );
}
