# SafeWalk Server (REST API + Website + Admin Panel)

Backend for the SafeWalk mobile app. It is built with **Node.js, Express and SQLite** and uses **JWT tokens** for login. It does **not** use Firebase.

One server gives you three things:

| Part | Address | Who uses it |
|------|---------|-------------|
| REST API | `http://<server>:3000/api` | The Flutter mobile app and the website |
| Website | `http://<server>:3000/` | Users: alerts, contacts, community reports, tips, helplines |
| Admin panel | the same address, log in as admin | Admin: users, alerts, reports moderation, tips, helplines |

## Run it

1. Install the newest **Node.js LTS (22.5 or newer)** from nodejs.org. Newer Node has SQLite built in, so no C++ build tools are needed. (Node 18 or 20 also works if npm can install the optional `better-sqlite3` package.)
2. Open a terminal in this `server` folder and run:

```
npm install
npm start
```

3. Open `http://localhost:3000` in a browser.
4. The terminal prints the address your **phone** should use (for example `http://192.168.1.20:3000`). The phone and the PC must be on the **same Wi-Fi**.

**Default admin login:** `admin@safewalk.local` / `Admin@123`. Change the password on the Account page after the first login, or set your own in a `.env` file (copy `.env.example` to `.env`).

### Windows firewall
If the phone cannot reach the server, allow Node.js through the firewall (Windows asks the first time) or run this once in an Administrator terminal:

```
netsh advfirewall firewall add rule name="SafeWalk 3000" dir=in action=allow protocol=TCP localport=3000
```

## Run the automated tests

`npm test` runs the code-level tests (21 tests). To test with the built-in database engine instead of `better-sqlite3`, set `SAFEWALK_SQLITE=node` first.

## About the automated tests

```
npm test
```

The tests start the server in memory and check registration, login, validation, contacts, alerts, community reports, admin permissions, blocking, password change, login lockout, live tracking, journey monitoring (overdue, arrived, expired), the privacy of the public link, the medical profile and nearby places.

## Database (SQLite file `data.db`, created automatically)

| Table | Main columns |
|-------|--------------|
| users | id, name, email (unique), phone, password_hash, role (user/admin), is_blocked, created_at |
| contacts | id, user_id, name, phone, priority |
| alerts | id, user_id, trigger_type, status (sent/cancelled), latitude, longitude, client_time, created_at, handled_status (open/acknowledged/resolved), admin_note |
| reports | id, user_id, category, description, latitude, longitude, status (pending/approved/rejected), created_at |
| tips | id, title, body, category |
| helplines | id, name, number, description |

Passwords are stored only as **bcrypt hashes**.

## REST API

Send the token as `Authorization: Bearer <token>`. Errors are JSON: `{ "error": "message" }`.

### Public
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/health` | Check that the server is running |
| GET | `/api/tips` | Safety tips |
| GET | `/api/helplines` | Emergency helplines |
| GET | `/api/reports/categories` | Report categories |
| POST | `/api/auth/register` | Create account `{name, email, password, phone?}` |
| POST | `/api/auth/login` | Log in `{email, password}` returns `{token, user}` |

### Logged-in user
| Method | Path | Purpose |
|--------|------|---------|
| GET / PUT | `/api/auth/me` | Read or update own profile |
| PUT | `/api/auth/password` | Change password `{oldPassword, newPassword}` |
| GET / POST | `/api/contacts` | List or add contacts |
| PUT / DELETE | `/api/contacts/:id` | Edit or delete a contact |
| PUT | `/api/contacts/sync` | Replace all contacts `{contacts:[...]}` (used by the app) |
| POST | `/api/alerts` | Upload an alert `{trigger_type, status, latitude?, longitude?, client_time?}` |
| GET | `/api/alerts` | Own alert history and summary |
| POST | `/api/reports` | Report an unsafe area `{category, description, latitude, longitude}` |
| GET | `/api/reports/nearby?lat=&lng=&radius_km=` | Approved reports near a point, with distance |
| GET | `/api/reports/mine` | Own reports and their status |
| DELETE | `/api/reports/:id` | Delete own report |

### Admin only (role = admin)
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/admin/stats` | Dashboard numbers, false-alarm rate, alerts per day |
| GET | `/api/admin/users?search=` | List users |
| PATCH | `/api/admin/users/:id` | Block or unblock `{is_blocked}` |
| DELETE | `/api/admin/users/:id` | Delete a user and their data |
| GET | `/api/admin/alerts?status=&handled=` | All alerts with user details |
| PATCH | `/api/admin/alerts/:id` | Set `{handled_status, admin_note}` |
| DELETE | `/api/admin/alerts/:id` | Delete an alert |
| GET | `/api/admin/reports?status=` | List reports |
| PATCH | `/api/admin/reports/:id` | Approve or reject `{status}` |
| DELETE | `/api/admin/reports/:id` | Delete a report |
| POST / PUT / DELETE | `/api/admin/tips[/:id]` | Manage tips |
| POST / PUT / DELETE | `/api/admin/helplines[/:id]` | Manage helplines |

### Try it with curl
```
curl http://localhost:3000/api/health
curl -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"admin@safewalk.local\",\"password\":\"Admin@123\"}"
```

## Live tracking, journey monitoring, medical ID and nearby help

| Method | Path | Who | Purpose |
|--------|------|-----|---------|
| POST | `/api/tracking/start` | user | Start sharing `{destination?, eta_minutes?, share_minutes?}`. With `eta_minutes` it is a monitored **journey**. Returns a secret `token` |
| GET | `/api/tracking/mine` | user | The running session (or `null`) |
| POST | `/api/tracking/:token/location` | owner | Send `{latitude, longitude, battery?}` (the app does this every 15 s) |
| POST | `/api/tracking/:token/arrived` | owner | End a journey as safe |
| POST | `/api/tracking/:token/stop` | owner | Stop sharing |
| GET | `/api/tracking/public/:token` | anyone with the link | Name, status, destination, ETA, last location, battery, trail. **No email or phone.** Medical info only if the user allowed it |
| GET / PUT | `/api/medical` | user | Emergency medical profile (blood group, allergies, ...) and `share_in_alerts` |
| GET | `/api/places/nearby?lat=&lng=&type=&radius_km=` | public | Hospitals / police / fire / pharmacy near a point, from OpenStreetMap plus admin places |
| GET | `/api/admin/tracking` | admin | Everyone who is sharing right now (overdue journeys marked) |
| GET/POST/PUT/DELETE | `/api/admin/places[/:id]` | admin | Manage emergency places |

**Session status** is worked out by the server: `active`, `overdue` (expected arrival time passed), `arrived`, `stopped` or `expired`.

**Public tracking page:** `http://<server>:3000/track.html?t=<token>`. It shows a map (OpenStreetMap), battery level, the OVERDUE warning and, if allowed, the medical info. It refreshes every 5 seconds and needs no login.

**Nearby places:** the server asks the Overpass API (OpenStreetMap) and caches each answer for 10 minutes. If the internet service is unreachable the answer still contains the places added by the admin, with a warning. Set `OVERPASS_URL` in `.env` to use a different Overpass server.

## Security measures
- Passwords hashed with bcrypt; JWT tokens expire after 7 days.
- Every protected route checks the token **and** that the account still exists and is not blocked.
- Admin routes check the admin role; normal users get 403.
- Input is validated on the server (email, phone, coordinates, lengths, allowed values).
- All database queries use prepared statements (no SQL injection).
- The website builds pages with text nodes, so user text can never run as HTML (no XSS).
- Five wrong passwords lock that email for five minutes.

## Limitations (be honest in the viva)
- Plain HTTP is used for local development. A real deployment needs HTTPS.
- The login lockout is kept in memory and resets when the server restarts.
- SQLite is perfect for a project and small deployments; a large system would use MySQL or PostgreSQL.
- Alerts are stored on the server, but the server does **not** send SMS itself. The phone does that.
- A tracking link works only for people who can reach the server. For people on other networks the server must be reachable from the internet (hosted online) or use a tunnelling tool.
- Anyone who has a tracking link can watch the location until sharing stops or expires. Treat the link like a key.
- Nearby places depend on the quality of OpenStreetMap data and on the Overpass service being online. Add important places in the admin panel.
