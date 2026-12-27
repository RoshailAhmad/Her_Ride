<div align="center">

<img src="public/icon.svg" width="72" alt="">

# Ride Her Way

**Ride booking for women, driven by women, with a 3D landing page and live tracking**

![Node.js](https://img.shields.io/badge/Node.js-22.9%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-database-4169E1?logo=postgresql&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?logo=three.js&logoColor=white)
![Accessibility](https://img.shields.io/badge/WCAG_AA-axe_checked-b80f50)

[![Ride Her Way demo. Click to watch the full video with sound.](docs/preview.webp)](docs/ride-her-way-demo.mp4)

**[Watch the full demo with sound](docs/ride-her-way-demo.mp4)**

[Features](#features) • [Screenshots](#screenshots) • [Run it](#run-it) • [How it works](#how-it-works) • [Database](#database) • [Security](#security) • [Deploy](#put-it-online)

</div>

---

## The idea

Many women in Pakistan plan their day around whether the ride home will be safe. Ride Her Way is a booking app where every driver is a woman, a person checks each driver before she can take a ride, and someone at home can follow the whole trip.

## Features

| | Passenger | Driver | Review team |
|---|---|---|---|
| **Before** | Sees the fare for three ride types before booking | Applies with her licence, car details and photos | Approves or declines each driver, with a reason |
| **During** | Tracks the car live, starts the ride with a 4-digit PIN | Gets requests instantly and moves through each step | Sees SOS alerts with the ride, driver and location |
| **Safety** | SOS button, tracking link that needs no account, emergency contact | Never sees the PIN, so she has to ask for it | Can call the passenger or her contact in one click |
| **After** | Rates the ride, saves favourite drivers, sees her history | Sees today's earnings and her rating | Marks alerts as resolved |

## Screenshots

### The landing page

The car turns almost twice as you scroll, from day to night and back. Visitors can also repaint it.

| | |
|---|---|
| ![Opening screen with the pink car under the words Ride her way](docs/screens/hero.jpg) | ![Rear of the car with a HER WAY number plate](docs/screens/plate.jpg) |
| ![Car door open beside the fare calculator](docs/screens/fare.jpg) | ![Car at night with its headlights on](docs/screens/night.jpg) |
| ![Car seen from above, following a glowing route to a heart](docs/screens/track.jpg) | ![Car repainted lilac with the colour picker](docs/screens/colour.jpg) |

### The app

**Live tracking.** The passenger's phone and the driver's screen, updating together.

![Passenger phone and driver dashboard showing the same car on the map](docs/screens/app-tracking.jpg)

**PIN start.** The ride begins only when the driver enters the passenger's PIN.

![Passenger phone showing the PIN and driver screen with the PIN entered](docs/screens/app-pin.jpg)

**SOS.** An alert reaches the review team and everyone following the shared link.

![SOS screen on the phone and the alert on the shared tracking page](docs/screens/app-sos.jpg)

## Run it

You need [Node.js 22.9 or newer](https://nodejs.org). You don't need to install a database.

```bash
git clone https://github.com/RoshailAhmad/Her_Ride.git
cd Her_Ride
npm install
npm start
```

Open <http://localhost:5000>. The first start creates the database in `data/` and adds demo accounts. On the sign-in page, press **Passenger**, **Driver** or **Review team**.

**See the whole flow:**

1. Open two browser windows, one of them private.
2. In the first, sign in as the driver and press **Go online**.
3. In the second, sign in as the passenger and request a ride.
4. Accept it, then press **Simulate the drive** and watch the car move on the passenger's map.

## How it works

```mermaid
flowchart LR
    P[Passenger] & D[Driver] & A[Review team] & H[Someone at home] --> W[Browser<br/>HTML, CSS, JavaScript]
    W -->|JSON requests| S[Express server]
    S -->|live updates| W
    S -->|parameterised SQL| DB[(PostgreSQL)]
    W --> T[Three.js car]
    W --> M[Leaflet map]
```

| Part | Technology |
|---|---|
| 3D page | Three.js. Scroll position moves the camera along one path |
| App | HTML, CSS and JavaScript, with no framework |
| Server | Node.js, Express 5, server-sent events for live updates |
| Database | PostgreSQL, built in through [PGlite](https://pglite.dev) or on any server |
| Maps | Leaflet and OpenStreetMap |

```
server/       Express app, security, fares, database schema and demo data
public/       Landing page, app, styles, fonts and the 3D model
web/          Source of the 3D scene (built into public/js/3d)
test/         API tests
scripts/      Create the first reviewer account
docs/         Demo video and screenshots
```

To change the 3D scenes, edit `FRAMES` and `PAINTS` at the top of [web/stage.js](web/stage.js), then run `npm run build`.

## Database

PostgreSQL with 10 tables and 1 view ([schema.sql](server/db/schema.sql)).

```mermaid
erDiagram
    users ||--o| drivers : "can be"
    users ||--o{ sessions : has
    users ||--o{ rides : requests
    drivers ||--o{ rides : drives
    drivers ||--o{ driver_documents : uploads
    places ||--o{ rides : "pickup and drop-off"
    rides ||--o{ ride_events : logs
    rides ||--o| ratings : receives
    rides ||--o{ sos_alerts : raises
    users ||--o{ favourites : saves
    drivers ||--o{ favourites : "saved in"
```

The database enforces the important rules itself:

- One live ride per passenger and one per driver.
- A driver who hasn't been approved can't be online.
- When two drivers accept the same ride at once, only one gets it.

## Security

- Passwords are hashed with scrypt.
- Sessions use HttpOnly, SameSite=Strict cookies, and only a hash of each session is stored.
- Every request checks the signed-in user's role, and fares are calculated on the server.
- SQL is parameterised, and text typed by users is escaped before it is shown.
- Only the review team can open driver photos.
- Sign-in attempts are limited, and five wrong PINs lock the ride start for 10 minutes.

## Accessibility

- Works with a keyboard, with visible focus and a skip link.
- Labels and live announcements for screen readers.
- A **Pause motion** button, and support for the "reduce motion" setting.
- A still picture of the car on devices without 3D.

Automated axe checks found no WCAG A or AA violations on the screens tested.

## Tests

```bash
npm test
```

Seven API tests cover sign-up, permissions, a full ride, two drivers racing for one ride, PIN lockout, driver approval and favourites. They pass on both the built-in database and a PostgreSQL 16 server.

## Put it online

1. Create a PostgreSQL database, for example on Supabase or Neon, and copy its connection string.
2. On a Node.js host, set `DATABASE_URL` and `NODE_ENV=production`. Demo accounts are never created in production.
3. Create the first reviewer (macOS or Linux):

   ```bash
   ADMIN_PASSWORD="at least 10 characters" DATABASE_URL="..." node scripts/make-admin.js "Name" email phone
   ```

Live updates are held in memory, so run one server instance.

## Known limits

- Distances are estimates (straight line x 1.3), and the map draws a straight line, not a road route.
- SOS alerts the review team inside the app. It doesn't contact the police by itself.
- Email addresses and phone numbers aren't verified yet.
- OpenStreetMap's public tiles are for light use. Choose a tile provider before a real launch.

## Credits

- **3D car:** [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Recoloured, simplified, logos removed.
- **Maps:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- **Fonts:** Yeseva One and Figtree, SIL Open Font License.
- **Video music:** an original piece made for this project.
