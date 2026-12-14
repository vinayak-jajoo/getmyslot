import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';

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
          <NavLink to="/" end>Schedule</NavLink>
          <NavLink to="/my-bookings">My bookings</NavLink>
        </nav>
      </header>
      <main>
        <Outlet context={{ notify }} />
      </main>
      <div className="toast-region" role="status" aria-live="polite">
        {toast && <p className="toast" key={toast.id}>{toast.text}</p>}
      </div>
    </>
  );
}
