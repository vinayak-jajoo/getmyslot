import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import './tokens.css';
import './app.css';
import App from './App.jsx';
import Schedule from './Schedule.jsx';
import MyBookings from './MyBookings.jsx';
import Rooms from './Rooms.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<App />}>
          <Route index element={<Schedule />} />
          <Route path="my-bookings" element={<MyBookings />} />
          <Route path="rooms" element={<Rooms />} />
          <Route path="*" element={<p className="empty">Page not found. <Link to="/">Open the schedule</Link></p>} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
