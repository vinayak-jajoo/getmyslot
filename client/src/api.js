// Every call to the server goes through request(). Failures throw a plain object
// { status, error, details } plus the rest of the error body (a 409 also carries
// `conflict` and `nextAvailable`). status 0 means the server could not be reached.
async function request(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw { status: 0, error: 'Cannot reach the server', details: {} };
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw { ...data, status: res.status, error: data.error ?? `Request failed (${res.status})`, details: data.details ?? {} };
  }
  return data;
}

const q = encodeURIComponent;

export const getSchedule = (date) => request(`/schedule?date=${q(date)}`);
export const createBooking = (booking) => request('/bookings', { method: 'POST', body: booking });
export const getMyBookings = (email) => request(`/bookings?email=${q(email)}`);
export const cancelBooking = (id, email) => request(`/bookings/${q(id)}?email=${q(email)}`, { method: 'DELETE' });
