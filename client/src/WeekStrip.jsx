import { useEffect, useState } from 'react';
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu';
import { getSchedule } from './api.js';
import { addDays, fmtDayMonth, fmtWeekday, weekDays } from './util.js';

// Mon–Sun of the selected date's week, each with its booking count.
// ponytail: one schedule call per day (7 per week); a week-range endpoint if this ever gets slow.
export default function WeekStrip({ date, todayDate, version, onSelect }) {
  const days = weekDays(date);
  const monday = days[0];
  const [counts, setCounts] = useState({}); // date -> count, or null when that day failed

  useEffect(() => {
    let live = true;
    const week = weekDays(monday);
    Promise.all(week.map((d) => getSchedule(d).then(
      (rooms) => rooms.reduce((n, r) => n + r.bookings.length, 0),
      () => null,
    ))).then((ns) => live && setCounts(Object.fromEntries(week.map((d, i) => [d, ns[i]]))));
    return () => { live = false; };
  }, [monday, version]);

  return (
    <nav className="week" aria-label="Week">
      <button type="button" className="btn btn-icon" aria-label="Previous week" onClick={() => onSelect(addDays(date, -7))}>
        <LuChevronLeft size={16} aria-hidden="true" />
      </button>
      <ol className="week-days">
        {days.map((d) => {
          const n = counts[d];
          const isToday = d === todayDate;
          return (
            <li key={d}>
              <button
                type="button"
                className={`day${isToday ? ' today' : ''}`}
                aria-current={d === date ? 'date' : undefined}
                onClick={() => onSelect(d)}
              >
                <span className="label">{fmtWeekday(d).slice(0, 3)}</span>
                <span className="mono day-date">{fmtDayMonth(d)}{isToday && <span className="sr-only">, today</span>}</span>
                <span className="mono day-count">{n == null ? '–' : `${n} booked`}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn btn-icon" aria-label="Next week" onClick={() => onSelect(addDays(date, 7))}>
        <LuChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}
