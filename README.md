<div align="center">

# SafeWalk

**One tap or one shake to alert the people you trust.**

A personal safety system: a Flutter mobile app, a REST API and a website with an admin panel.

![Flutter](https://img.shields.io/badge/Flutter-02569B?style=for-the-badge&logo=flutter&logoColor=white)
![Dart](https://img.shields.io/badge/Dart-0175C2?style=for-the-badge&logo=dart&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)

*Mobile Application Development semester project, COMSATS University Islamabad*

</div>

---

## DEMO

### [▶ Watch the DEMO video](Demo.mp4)

---

## What is inside

| Part | Folder | Technology |
|------|--------|------------|
| Mobile app (Android) | `lib/` (this folder) | Flutter, Dart, Provider, SQLite |
| REST API + website + admin panel | `server/` | Node.js, Express, SQLite, JWT |

The app is **offline-first**: SOS, shake detection, contacts and history work with no internet. When the user logs in, data is also synced with the server. The server does **not** use Firebase.

## Features

### Emergency
| Feature | What it does |
|---------|--------------|
| SOS button | Large pulsing button that starts the alert flow |
| Shake to alert | Three hard shakes within two seconds (accelerometer) |
| Voice-activated SOS | Say a secret word while the app is open |
| Cancel countdown | 3 to 15 seconds to stop a false alarm |
| Alert message | Text, map link, battery level, live-tracking link and (optional) medical info |
| Send | SMS to all contacts or one person, share, call a contact or a helpline |
| Low battery alert | Prepares a message when the battery falls to your chosen level |

### Safety tools
| Feature | What it does |
|---------|--------------|
| Live location sharing | Contacts follow you on a map through a secret link |
| Journey monitor | Set a destination and arrival time. If you are late the link shows OVERDUE and the app starts an SOS alert |
| Nearby help | Hospitals, police, fire stations and pharmacies near you (OpenStreetMap plus admin places) |
| Medical ID | Blood group, allergies, medicines, doctor. Private unless you share it |
| Community reports | Report unsafe places; the admin approves them before others see them |
| Safe check-in | Timer that starts an alert if you do not confirm you are safe |
| Fake call | Realistic incoming call to leave a situation |
| Tips and helplines | Managed by the admin, cached for offline use |

### Website and admin panel
- **Users:** dashboard, alerts, contacts, live sharing, nearby help, community reports, medical ID, tips, helplines, account.
- **Admin:** statistics and chart, users (block, delete), alerts (acknowledge, resolve, notes), report moderation, live sessions (overdue journeys in red), emergency places, tips, helplines.
- **Public tracking page** for the people who receive a tracking link (no login).

## How the alert works

```mermaid
flowchart TD
    A[SOS button, shake, voice, check-in, journey or low battery] --> B[Cancel countdown]
    B -->|cancelled| C[Saved as cancelled]
    B -->|time ends| D[Read GPS location]
    D --> E[Build message: map link, battery, tracking link, medical info]
    E --> F[Save on phone, upload to server when online]
    F --> G[Alert ready: SMS, share, call helpline]
```

## Run the server

```bash
cd server
npm install
npm start
```

Open `http://localhost:3000`. The terminal prints the address your phone must use (for example `http://192.168.1.20:3000`). Default admin: `admin@safewalk.local` / `Admin@123` (change it on the Account page). Details and the full API list are in [`server/README.md`](server/README.md).

```bash
npm test      # 20 automated API tests
```

## Run the app

```bash
flutter pub get
flutter devices
flutter run
```

1. Use a **physical Android phone** (sensors, GPS, microphone and SMS cannot be tested on an emulator). Phone and PC must be on the **same Wi-Fi**.
2. Add the permissions from [`docs/android_manifest_additions.txt`](docs/android_manifest_additions.txt) to `android/app/src/main/AndroidManifest.xml`.
3. In the app's login screen type the server address and press **Test connection**, or choose **Continue without an account**.

```bash
flutter test  # unit tests for the shake algorithm and models
```

## Project structure

```
lib/
├── main.dart            App start, providers, login gate
├── core/                Theme, constants, helpers
├── models/              Contact, incident, report, place, medical, tracking session
├── data/                SQLite helper
├── services/            Shake detector, location, battery, alerts, REST API client
├── providers/           SOS, auth, sync, tracking, voice, battery, medical, ...
├── screens/             All pages
└── widgets/             SOS button, soft card, sensor meter
server/
├── server.js, db.js     REST API and database
├── public/              Website, admin panel, public tracking page
└── test/                Automated API tests
```

## Limitations

- **The user presses Send.** The app opens the SMS app with the message ready. Fully automatic SMS needs the SEND_SMS permission, which Google Play restricts to default SMS apps and approved use cases.
- **Foreground only.** Shake detection, voice listening, live-location updates and timers work while the app is running; Android stops the microphone for apps in the background.
- **Voice SOS accuracy** depends on the phone's speech service and language; the system may beep when listening restarts.
- **Tracking links** work only for people who can reach the server (same Wi-Fi, or a server hosted on the internet). The development server uses plain HTTP.
- **Nearby help** needs internet and depends on OpenStreetMap data quality.
- GPS can be slow indoors; the last known position is used as a fallback.
- Android only.

## Roadmap
- [ ] Android foreground service so shake, voice and tracking work with the screen off
- [ ] Trusted circle: private groups that share locations
- [ ] Emergency audio recording with the user's permission
- [ ] Secret PIN (duress) alert and scheduled safety reminders
- [ ] Safe-route suggestions using community reports
- [ ] HTTPS hosting and push notifications

## Team

| Member | Responsibility |
|--------|----------------|
| Maimoona Amjid | UI/UX design, SOS and fake call screens |
| Danyal Ali | Emergency contacts, permissions, local database |
| Muhammad Adil Zahid | Shake detection and threshold testing |
| Kamil Khan | Location, alert message, sending logic |
| Wajahat Hussain | Check-in timer, notifications, testing, documentation |

**Course:** Mobile Application Development, BSE-5B, COMSATS University Islamabad
**Instructor:** Sir Muhammad Javed Raza

## Disclaimer

SafeWalk is an academic project and a helper tool. It does not replace emergency services. In a real emergency, always contact the official helplines.

## Acknowledgements
- [Flutter documentation](https://docs.flutter.dev)
- [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and the Overpass API
- [Android motion sensors guide](https://developer.android.com/develop/sensors-and-location/sensors/sensors_motion)
- [Material Design 3](https://m3.material.io)
