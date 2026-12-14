# GetMySlot

**Shared room booking for any organisation, with no double bookings.**

## The problem

Shared rooms (meeting rooms, labs, the one quiet room on the floor) are usually booked in a chat group or a spreadsheet. Two people claim the same hour, nobody can see at a glance what is free, and the clash is found when both groups turn up at the door.

GetMySlot is one page that shows every room's day as a timetable. Anyone can pick a free slot and book it. The server makes sure two bookings for the same room never overlap, even when both are made at the same moment.

## Example uses

- **College clubs** sharing seminar rooms and labs between societies.
- **Office teams** booking huddle and conference rooms.
- **Coworking spaces** letting members reserve meeting rooms by the half hour.

## Features

- **Day schedule:** a timetable of every room, in 30-minute columns. Booked, past and closed time is marked, and an orange line shows the current time. On today, the grid opens scrolled so the current time sits about an hour in.
- **Bookings in plain words:** each block shows "Purpose · Booked by", the time and "1 person" / "N people". "Booked by" can be a name, team or club.
- **Room headers:** the name, "20 seats · Lab", and today's status: "Free now · until 13:00", "In use · free at 11:00" or "Closed now".
- **Week strip:** Monday to Sunday, each day with its free bookable hours ("9h free"). It has previous/next week, a "Jump to date" input and Today.
- **Find a slot:** enter how many people and how long. Free cells that don't fit get a muted wash, rooms that are too small say "Too small for N", and the first three matches are buttons that open the booking form already filled in ("+N more" for the rest). On phones it folds behind a "Find a slot" toggle.
- **Booking form:** a side drawer with per-field validation. A clash shows who has the slot and offers the next free start.
- **My bookings:** your upcoming bookings, found by email, each with Cancel. Only the email that booked can cancel.
- **Rooms (admin):** `/rooms` lists every room (type, capacity, hours) and has an Add room form. Adding a room needs the admin key, which is kept for the browser tab only.
- **Day summary and legend** below the grid.
- **Accessible:** real table semantics, keyboard navigation, visible focus, live regions for status and errors, and contrast-checked colours.

## Tech

| Part   | Stack |
|--------|-------|
| Server | Node 20.19+, Express 5, Mongoose 9 (MongoDB), express-validator |
| Client | Vite 8, React 19, React Router 8, plain CSS, react-icons (Lucide set only) |
| Tests  | Jest + Supertest (server), `node:test` (client helpers) |

## Architecture

```
client/  (Vite dev server, proxies /api → :5050)
  src/Schedule.jsx       day grid, find a slot, room status
  src/WeekStrip.jsx      Mon–Sun navigation
  src/BookingDrawer.jsx  booking form in a <dialog>
  src/MyBookings.jsx     bookings by email, cancel
  src/Rooms.jsx          room list, Add room (admin key)
  src/util.js            pure helpers (time maths, slot finding), unit-tested
server/
  routes/index.js        routes + express-validator chains
  controllers/           resources, bookings
  services/availability.js  pure booking rules (30-min grid, max 2 h, past, next free start)
  models/                Resource, DaySchedule
  middleware/            admin key → 401, validation → 400, error handler → { error, details }
```

### Race-free booking without transactions

Each room's day is **one document**, `DaySchedule { resourceId, date, bookings: [...] }`, with a unique index on `(date, resourceId)`. A booking is accepted in two steps:

1. **Upsert** the day document if it doesn't exist. If two first bookings of a day race, the unique index lets only one insert, and the other just carries on.
2. **One conditional `findOneAndUpdate`:** `$push` the booking only if no existing booking overlaps `[start, end)`:

   ```js
   { resourceId, date, bookings: { $not: { $elemMatch: { start: { $lt: end }, end: { $gt: start } } } } }
   ```

MongoDB applies a write to a single document atomically, so concurrent requests for the same room and day are serialised. The first one wins. The others no longer match the filter and get **409** with the clashing booking and the next free start. Ranges are half-open, so back-to-back bookings (10:00 end, 10:00 start) are allowed.

**Why no transactions:** multi-document transactions need a replica set. This design needs only a standalone `mongod`, which is the easiest thing to run locally or in Docker. It's also simpler: there's nothing to retry and no read-then-write window. A test fires 10 parallel POSTs for the same slot and checks that exactly one 201 and nine 409s come back.

## Setup

Requirements: **Node 20.19+** and **Docker** (for MongoDB).

```bash
# 1. MongoDB
docker run -d --name getmyslot-mongo -p 27017:27017 mongo:8

# 2. Server config (then set ADMIN_KEY in server/.env to a long random value)
cp server/.env.example server/.env

# 3. Install root, server and client (a postinstall runs the other two)
npm install

# 4. Sample rooms (Huddle Room, Conference Room, Chemistry Lab, Computer Lab)
npm --prefix server run seed
```

`server/.env` keys:

| Key | Purpose |
|-----|---------|
| `PORT` | API port (default 5050) |
| `MONGO_URI` | the app's database |
| `MONGO_URI_TEST` | the test database; its name must end in `_test`, because the tests drop it |
| `ADMIN_KEY` | the key needed to add rooms (header `x-admin-key`, or the Admin key field on the Rooms page). If it isn't set, nobody can add rooms. |

The seed script (`npm --prefix server run seed`) writes rooms directly to the database, so it doesn't need the key.

## Run

```bash
npm run dev
```

This starts the API on http://localhost:5050 and the client on http://localhost:5173, which proxies `/api`.

## Tests

```bash
npm test
```

This runs **76 server tests** (Jest + Supertest against `MONGO_URI_TEST`, including the concurrency and admin-key tests) and **12 client tests** (`node --test client/src/util.test.js`). MongoDB must be running. The tests set their own `ADMIN_KEY`.

## API

| Method | Path | Body / query | Responses |
|--------|------|--------------|-----------|
| GET    | `/api/resources` | – | 200 rooms sorted by name |
| POST   | `/api/resources` | header `x-admin-key`; `{ name, type: room\|lab, capacity, openMinute?, closeMinute? }` | 201, 400 `{ details }`, 401 `{ error: 'Admin key required' }`, 409 duplicate name |
| GET    | `/api/schedule` | `?date=YYYY-MM-DD` | 200 every room with that day's bookings (no emails) |
| POST   | `/api/bookings` | `{ resourceId, date, start, end, attendees, email, title, name }` | 201, 400 `{ details }`, 404 room, 409 `{ conflict, nextAvailable }` |
| GET    | `/api/bookings` | `?email=` | 200 that person's bookings that haven't ended |
| DELETE | `/api/bookings/:id` | `?email=` | 204, 403 not yours, 404 |

Times are whole minutes from midnight on a 30-minute grid. A booking lasts at most 120 minutes and must sit inside the room's hours. Every error is JSON: `{ error, details? }`.

## Screenshots

| | |
|---|---|
| ![Schedule](docs/screenshots/schedule.png) | ![Hover preview](docs/screenshots/hover-preview.png) |
| ![Booking validation](docs/screenshots/drawer-validation.png) | ![Conflict](docs/screenshots/conflict.png) |
| ![My bookings](docs/screenshots/my-bookings.png) | |

The files in `docs/screenshots/` are `schedule.png`, `hover-preview.png`, `drawer-validation.png`, `conflict.png` and `my-bookings.png`. They were taken before steps 2–8 of the latest round: the neutral wording, the decluttered room header, the find-a-slot wash and matches, and the week strip's free hours with Jump to date. The Rooms page has no screenshot yet.

## Design decisions

- **One document per room per day:** this makes the overlap check a single atomic write (see above) and makes the day grid one query.
- **Minutes from midnight, dates as strings:** there's no time-zone maths on the wire. The server works in one local time zone.
- **Email as the cancel key, never exposed:** the schedule and 409 responses leave the email out, so it can't be read and reused to cancel someone else's booking.
- **Pure rules in `services/availability.js` and `client/src/util.js`:** they're unit-tested without a database or a browser.
- **A printed-timetable look:** one signal colour, all colours in `tokens.css`, no gradients or shadows, and icons only where they label something.

## Known limitations and next steps

- **No accounts.** Anyone who knows an email can see and cancel that person's bookings. Next step: sign-in (magic link or SSO).
- **One time zone**, the server's.
- **No recurring bookings, no editing** (cancel and rebook instead).
- **No indexes on `bookings.email` / `bookings._id`.** Listing and cancelling scan day documents. Add multikey indexes when volume grows.
- **One shared admin key, not admin accounts.** Whoever has `ADMIN_KEY` can add rooms. There's no editing or removing rooms yet, and no audit of who added what.

## AI development experience (Code0)

I used Code0 inside VS Code for most of the build, with Claude as the provider. My
general workflow was: describe the feature and the constraints, read the plan Code0
proposed, push back or approve, let it work through the task list, and then check the
result myself before committing. Code0 can't change code until a plan is approved,
which turned out to be useful. It made me think about the design up front instead of
reviewing a big diff afterwards.

### Tasks where I used Code0

**1. Designing double-booking prevention**
The core requirement was that two people can never book the same room at the same
time, even if they click at the same moment. My MongoDB runs as a single server, so
transactions weren't available. I asked Code0 to plan the backend around that. It
proposed storing each room's day as one document and adding a booking with a single
conditional update that only succeeds if nothing overlaps. MongoDB applies a write
to one document atomically, so two requests can't both succeed. It also suggested
never returning booker emails publicly, since the email is what allows a cancellation.
*What I checked:* the overlap condition (`start < newEnd && end > newStart`), and that
back-to-back bookings (10:00–11:00 then 11:00–12:00) are allowed. I made sure the plan
included a concurrency test before approving it.

**2. Building the API and its tests**
Code0 worked through the approved plan: models, validation, error handling, a seed
script and 73 tests. One test fires 10 bookings for the same slot in parallel and
expects exactly one 201 and nine 409s.
*What I checked:* I ran the suite, booked the same slot twice with curl (201, then 409
with a suggested next free time) and ran the seed script twice to confirm it doesn't
duplicate rooms. I also temporarily removed the overlap check to make sure the tests
actually fail without it, and they did.
*Where it got stuck:* the database tests failed with "Missing required sub-document
'driver'". Code0 ruled out its own code but guessed wrongly that something other than
MongoDB was on the port. I tracked down the real cause with another AI assistant: the
new MongoDB driver loads a module with a dynamic `import()`, which Jest blocks unless
Node runs with `--experimental-vm-modules`. Changing the test script fixed it.

**3. Code review**
Code0's final task ran its PR Reviewer agent over the backend. It found five real
problems: a room could be created with a closing time before its opening time (so it
could never be booked), "My bookings" was out of order for someone with two rooms on
the same day, the test database setting in `.env` was ignored, an interrupted test run
left data behind, and the server hung instead of exiting when port 5050 was taken.
*What I checked:* I read each fix. For the ordering bug, Code0 showed the new test
failing before the fix and passing after.

**4. Frontend and accessibility**
I gave Code0 a specific visual direction (a printed timetable: paper and ink colours,
one accent colour, monospace times) plus a list of things to avoid, so the UI wouldn't
look like a generic template. Before writing any code, it pointed out that my accent
colour failed WCAG AA contrast for button text (3.9:1, where 4.5:1 is required). I
switched the whole palette to a darker shade, which passes at 4.75:1 and keeps a
single accent colour. It used native `<dialog>` elements for the booking drawer, which
gave focus trapping and Escape-to-close without extra code, and kept the selected date
in the URL so refresh and Back work. Its review caught a mismatch where the client
accepted `ann@example.c` but the server rejected it.
*What I checked:* the build has no warnings, and a grep confirms colours only live in
`tokens.css`.

**5. Fixing issues found in browser testing**
Code0 has no browser, so I tested the UI in one (using Playwright through another AI
assistant). That found five issues: booked cells had no padding, the new booking got
focus but showed no focus ring, the Book button stayed enabled when every duration was
taken, the favicon was missing, and the room column took half the screen on a phone.
I described the symptoms to Code0's Bug Hunter agent, which found the causes; for
example, a more specific `.grid td { padding: 0 }` rule was overriding the booked cell
padding.
*What I checked:* I re-tested all five in the browser after the fixes.

### What I took away from it
- Approving a plan before any code exists was the most valuable part. Reading the plan
  for the booking logic took ten minutes and saved me from reviewing a large diff
  blind.
- Code0 was strong at finding edge cases and reviewing its own work, but it can be
  confidently wrong about root causes (the MongoDB error), so I verified its
  explanations rather than accepting them.
- It can't see the UI. Every visual and interaction problem was found by actually
  using the app in a browser, not by the tests.
- Being specific about constraints (design rules, things to avoid, exact API
  behaviour) made the output much better than open-ended requests did.
