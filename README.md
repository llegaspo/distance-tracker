# DistTracker — distance, displacement & fare tracker for Huawei Watch Fit 5

A Huawei **Lite Wearable** app (the framework used by the Watch Fit / Watch GT
series) that tracks a trip via the watch's built-in GPS and prices it like a
meter:

- **START / STOP** buttons to control tracking.
- Live **distance** (sum of the GPS path) and **displacement** (straight line
  from the start point to where you are now).
- A **price per km** (plain number, no currency) that can be set **before,
  during, or after** a trip — the summary screen always lets you (re)price a
  finished trip and recalculates the total.
- An extra, time-based charge: **add X every N minutes** (both adjustable),
  stacked on top of the distance fare.

```
total = rate × km  +  extra × floor(elapsed minutes / interval)
```

## Screens

| Screen | What's on it |
|---|---|
| **Track** (home) | status line, DISTANCE, DISPLACEMENT, TIME, live PRICE, START/STOP |
| **Pricing** (swipe up from home) | RATE/KM, TIME EXTRA, EVERY (MIN) — each with − / + buttons; long-press for big steps (±5) |
| **Trip done** (after STOP) | final distance/displacement/time, TOTAL with DIST + TIME breakdown, DONE |
| **Price this trip** (swipe up on summary) | same − / + controls; TOTAL updates live and the values become the defaults for the next trip |

Gestures: watches in this class have **no keyboard**, so all numbers are
entered with − / + buttons. Swipe right on the home screen exits the app —
deliberately disabled while a trip is recording. The screen is kept awake
during tracking (lite wearable apps cannot run in the background).

## Why this stack (research summary, July 2026)

- The **Watch Fit 5 / Fit 5 Pro** (announced April 2026) run Huawei's
  lightweight wearable platform (branded "HarmonyOS 6.1"), **not** full
  HarmonyOS — no ArkTS apps.
- Third-party apps **are** supported: users install them from the AppGallery
  section inside the **Huawei Health** phone app (Devices tab). Huawei's
  support page "Managing apps on your HUAWEI watch" explicitly lists the
  Watch Fit 5 / Fit 5 Pro.
- The development target is the **Lite Wearable JS framework** in DevEco
  Studio: FA model, `.hml` + `.css` + `.js` pages, `@system.*` APIs. This repo
  mirrors the scaffold of Huawei's official 2026 samples
  (github.com/Explore-In-HMOS-Wearable).
- GPS is available to third-party apps via `@system.geolocation`
  (`ohos.permission.LOCATION`), and the Fit 5 has dual-band GNSS.
- **Caveat:** as of July 2026 Huawei's developer sample repos list Fit 3/4 as
  lite-wearable targets but not yet Fit 5 — the consumer side already supports
  Fit 5 app installs, but confirm Fit 5 debugging on the Huawei developer
  forum if the DevEco Assistant refuses the device.

The lite runtime supports only a subset of ES6 (no Promise/async, no spread,
no Map/Set); the test suite enforces that subset on all watch-side JS.

## Project layout

```
entry/src/main/
├── config.json                      # FA manifest: liteWearable, LOCATION+VIBRATE perms
├── js/MainAbility/
│   ├── app.js
│   ├── common/tracklogic.js         # pure trip math (haversine, jitter filter, fare)
│   └── pages/
│       ├── index/                   # track + pricing screens (vertical swiper)
│       └── summary/                 # trip result + after-the-fact pricing
└── resources/base/                  # strings + generated icons
test/                                # Node test suite (see below)
tools/gen-icon.mjs                   # regenerates the app icons
```

GPS handling: fixes with accuracy worse than 30 m are dropped; movement under
3 m is treated as jitter and not accumulated (the anchor point survives, so
slow walking still adds up). The trip autosaves every 15 s, so a crash or
accidental exit won't lose it.

## Build & install (DevEco Studio)

1. Install **DevEco Studio** (5.x/6.x) and open this project (hvigor,
   `faMode`). If the IDE complains about the scaffold version, create a new
   **[Lite] Empty Ability** project (device type *Lite Wearable*, language
   *JS*) and copy `entry/src/main/` over it.
2. Set your own `bundleName` in `entry/src/main/config.json` (currently
   `com.jed.distancetracker`) and create a matching app in
   **AppGallery Connect**.
3. Signing (debug): *Build → Generate Key and CSR* → upload the `.csr` in AGC
   (*Certificates, App IDs & Profiles*) → register your watch **UDID**
   (*Devices*) → create a debug **profile** (`.p7b`) → enter all of it in
   *File → Project Structure → Signing Configs*.
4. *Build → Build Hap(s)* → `entry-default-signed.hap` (only signed debug
   HAPs install).
5. Install the **HUAWEI DevEco Assistant** app on the phone paired to the
   watch (via Huawei Health), copy the `.hap` into the phone's `haps` folder,
   and push it to the watch from the assistant's *Lite Wearable* tab. Get the
   watch UDID from the same app for step 3.
6. The watch needs **location enabled**; first GPS fix outdoors can take
   30+ seconds — the app shows `GPS SEARCH...` until then.

The DevEco previewer renders the UI but has **no GPS/vibrator**, so tracking
itself must be tested on the watch.

## Tests

```
npm test          # 31 tests, no dependencies (Node ≥ 22.15)
```

- `test/tracklogic.test.mjs` — geodesy (haversine vs known distances),
  jitter filtering, fare math, boundary cases.
- `test/app.smoke.test.mjs` — runs the **real page code** with `@system.*`
  stubbed via Node module hooks: full trip lifecycle (start → GPS fixes →
  stop → summary → reprice), plus static checks that every HML handler,
  binding, and CSS class exists, `config.json` is consistent with the file
  tree, and the watch JS stays inside the lite ES6 subset.
