import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { LuCalendarDays, LuCheck, LuListChecks } from 'react-icons/lu';

// Layout: top bar, the page, and one toast at a time in a live region.
export default function App() {
  const [toast, setToast] = useState(null);
  const notify = useCallback((text) => setToast({ id: Date.now(), text }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <>
      <header className="topbar">
        <span className="brand">GetMySlot</span>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" end><LuCalendarDays size={16} aria-hidden="true" />Schedule</NavLink>
          <NavLink to="/my-bookings"><LuListChecks size={16} aria-hidden="true" />My bookings</NavLink>
          {/* No icon: the icon set is limited to the places the design names. */}
          <NavLink to="/rooms">Rooms</NavLink>
        </nav>
      </header>
      <main>
        <Outlet context={{ notify }} />
      </main>
      <div className="toast-region" role="status" aria-live="polite">
        {/* Every toast so far reports a success. */}
        {toast && <p className="toast" key={toast.id}><LuCheck size={16} aria-hidden="true" />{toast.text}</p>}
      </div>
    </>
  );
}
