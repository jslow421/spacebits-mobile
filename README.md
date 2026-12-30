# SpaceBits mobile

An Expo (React Native) app for [SpaceBits](https://www.spacebits.net): upcoming rocket launches with a countdown, near-Earth asteroids, the people in space right now, and when the International Space Station passes over you.

## Run it

Needs Node 22.13 or later.

```sh
npm install
npx expo start
```

Then open the project in Expo Go, or press `i`, `a` or `w` for an iOS simulator, Android emulator or the browser.

Expo Go for SDK 58 may not be in the app stores yet. If your copy can't open the project, build it locally instead (needs a Mac with Xcode for iOS, or Android Studio for Android):

```sh
npx expo run:ios
npx expo run:android
```

## Tonight

The app opens on the Tonight tab, one local answer for the coming night. Tonight is 18:00 to 06:00 in the phone's time zone; before 06:00 it is still the night that began the evening before.

- **Next ISS pass** for the viewing place saved on the ISS tab, from the same calculation, saying whether it is tonight or later.
- **Aurora outlook**: the highest Kp forecast for what is left of the night, from `/space-weather`, worked out as on the website. Kp describes the whole planet, so it says nothing about the chance of seeing aurora from any one place.
- **Launches before morning**: those with a confirmed liftoff time before 06:00. A hold, a tentative time or an estimate isn't placed in the night, whatever date it has. With none to list, the next launch is shown instead.
- **Closest asteroid** in today's near-Earth object feed.
- **Ping Voyager**, the way into the simulation below, saying when the last ping arrives.

Each part loads and fails on its own, and a pull reloads all of them (on the web, a Refresh button does). Nothing fetches the ISS trajectory until a place is saved. After that, because this screen opens with the app, it is downloaded again only once the last one is over six hours old, or no longer reaches the present.

## Launch schedule

The Launches and Tonight tabs, each launch, reminders and the widget share one schedule from `/upcoming-launches`: up to 25 launches from Launch Library 2, soonest first, collected every 15 minutes. No key is needed, and the app never calls Launch Library itself.

- Only a confirmed time (`liftoff_at`, with status “Go” to the second or minute) is shown as a time, counted down to or used for alerts. It's shown in the phone's time zone.
- Anything else shows its status and only as much of the date as is known, in UTC: a day, week, month, quarter, half or year.
- A launch whose time has passed says so, and nothing about how it went.
- A schedule collected over an hour ago is out of date. The screens say how old it is and hide countdowns. Alerts that are set stay as they are, no new ones are set, and the widget keeps what it has.
- A response with any row the app can't read is refused whole, and the last good one stays on screen. The same goes for an error. After a 503 the app waits at least 60 seconds before asking again. “Offline” and “unavailable” are told apart, and both differ from a schedule with no launches in it.
- The schedule is held in memory, not saved, so a cold start with no signal has nothing to show.

Links take the launch's UUID: `spacebits://launches/<uuid>` opens the app, and Share sends `https://www.spacebits.net/upcominglaunches#launch-<uuid>`, which needs the website's move to Launch Library 2 to be released. A numeric link from the old schedule opens a saved reminder if there is one, and otherwise says that it has expired.

## Launch results

“Launch results” on the Launches tab lists up to 20 recent launches and how each one went, from `/launch-results`. Outcomes are collected hourly. The screen shows when that last happened, and warns once it was more than three hours ago. The IDs are the same as the schedule's, but the two are loaded and shown separately.

## Launch reminders

Each launch has a bell. Turning it on sets alerts 24 hours, 1 hour and 10 minutes before the confirmed liftoff time. They are local notifications: there is no push server and no account. The app asks for permission the first time a bell is turned on.

The app brings the scheduled alerts up to date each time it loads the schedule, when it returns to the foreground, and from a background task.

What to expect:

- **A change in the schedule is only noticed when the app loads it.** Background refresh is best effort: the system decides when it runs, often hours apart on iOS, and not at all on the iOS simulator or after the app is swiped away there. Until a refresh, alerts fire at the old time.
- A launch without a confirmed time keeps its bell on, and gets alerts once one is confirmed. A hold, or a time that's no longer confirmed, cancels the alerts and keeps the bell.
- A launch that slips keeps its ID, so its alerts move with it.
- Followed launches that aren't among the 25 listed are shown under the schedule, where they can be turned off, unless their time has passed.
    - If the schedule already reaches past a missing launch's time, it was moved or pulled, so its alerts are cancelled. They're set again if it's listed with a new time.
    - If a missing launch is later than everything listed, its alerts stay at the last time listed. A change to that time can't be seen until it's listed again.
- A failed load changes no alerts.
- A followed launch is forgotten four weeks after its time. One that was moved, or never had a time, is forgotten after three months out of the feed.
- Android 14 and later don't allow exact alarms until the person turns them on, so alerts may arrive late. The app says so and links to the setting, and such alerts give the time rather than how long is left.
- The app also says when the "Launch reminders" notification category has been turned off on Android.
- Force stopping the app on Android cancels its alerts until it's next opened.
- There are no reminders on the web.
- The app's data is kept out of Android backup, so bells aren't restored to a new phone. (Some manufacturers' phone-to-phone transfer may copy it anyway.)

Try them in a development build (`npx expo run:ios` or `npx expo run:android`). Expo Go can't run the background task, and doesn't use this app's Android permissions.

### Reminders saved before Launch Library 2

Earlier builds followed launches by RocketLaunch.Live's numbers, which have no link to the new UUIDs. The app never matches them by name or date. After an upgrade:

- They're listed apart on the Launches tab, and can be turned off. Their alerts stay set, and the app keeps them up to date from the old `/upcomingLaunches`, which it only calls while any remain. The window alerts of the old schedule keep working.
- The person can replace one with a launch on the new schedule, from the old reminder or from the launch. That turns off the old alerts and follows the new launch.
- Turning on a bell while an old reminder could still alert, because its time is ahead or none holds, first asks whether it's for that one, so that one launch doesn't alert twice.
- If the old schedule keeps answering with errors, or stays out of date, for a full day, their alerts are paused and the app says why. The day is counted from the first such answer the app sees, and a good one starts it over, so a single failure never pauses anything. The reminders are kept, and resume if it answers again. Being offline pauses nothing.

The new follows are saved under `spacebits.launch-reminders.v2`. The old ones stay under `spacebits.launch-reminders`, in the same form as before.

### Rolling back

Rolling back means reverting the Launch Library 2 commit and rebuilding, then installing that build over this one. The older build reads only `spacebits.launch-reminders`:

- Old reminders that weren't replaced or turned off are still there, with their alerts, including any that were paused. There are no duplicates.
- **Reminders set or replaced on the new schedule don't carry over.** The older build cancels their alerts the first time it syncs, so those launches alert no one until they're followed again. They stay saved, unused, and come back with the next upgrade.
- A launch followed again in the older build and also still saved from before alerts twice after upgrading again, until one of the two is turned off. It will be listed with the old reminders.
- The widget may show the newer data, credited to RocketLaunch.Live, until the older build writes it again. A tap on it then, or an app link with a UUID, says the launch isn't on the schedule.

## People in space

The People tab lists everyone in orbit by station, with their agency and nationality, how long they've been on this flight and their days in space across all flights. The days on this flight are whole days since launch, counted on the phone. The career total comes from the API and is as of its last snapshot, though it's never shown as less than the current flight. Anything the API doesn't give is left out.

## ISS pass alerts

The ISS tab lists the passes of the space station that should be visible from one viewing place: when to look, where it appears, how high it gets and where it goes. Set the place from the device's location or by typing coordinates. One switch then sets an alert 10 minutes before each pass. As with launches, these are local notifications, and the app asks for permission when the switch is first turned on.

The coordinates are kept only on the phone, out of Android backup (`android.allowBackup` is off) and out of iCloud backup, which the storage library skips by default. They are never sent anywhere: passes are calculated on the device, from a NASA trajectory that is the same for everyone. A pass is listed while the station is sunlit, at least 10° up, with the Sun at least 6° below the horizon. The calculation is the one the website uses, in `src/lib/iss/`.

What to expect:

- **Predictions only change when the app loads a newer trajectory.** NASA issues one every few days, and sooner after a manoeuvre. The app warns when the one it has is more than four days old.
- The trajectory is about 600 KB, so it is loaded less often than the other feeds. The background task fetches it when the last download is over six hours old, and only while alerts are on. Background refresh is as best effort as it is for launches.
- Alerts are set for the next 20 passes at most, because iOS holds 64 pending notifications and launch reminders need some. Opening the app, or a background refresh, tops them up.
- Location is only read when you press the button, and a rough one is enough. Android is asked for approximate location alone.
- Without exact alarms on Android, alerts may arrive late, and give the time rather than how long is left.
- The app also says when the "ISS passes" notification category has been turned off on Android.
- On the web the passes are listed, but there are no alerts.

The calculation can take a few seconds, and the app stays usable meanwhile. In a development build, the console says how long each one took. Adding this feature added a native module, so development builds made before it need rebuilding.

## Pointing guide

“Point me there” on a pass, or a tap on its alert, opens a guide to finding the station in the sky. Point the top edge of the phone at the sky like a TV remote: an arrow says which way to turn and tilt until it's on target. It leads to where the station will appear, then follows the station across. The same directions are always written out: compass direction, height above the horizon and where it heads next. It's a guide, not a camera view.

What to expect:

- **Phone compasses can be off**, by a few degrees or a lot near metal and magnets. Moving the phone in a figure eight helps, and the app warns when the magnetic field is far from the Earth's.
- The phone works out its direction from the accelerometer and magnetometer, which need no permission. The compass is corrected to true north for the viewing place with the World Magnetic Model 2025, which holds until 2030.
- The live position comes from the NASA trajectory. Without one, the guide points at where the pass peaks and then where it ends, and says that it's approximate.
- While the guide is open, the screen is kept awake from 10 minutes before the pass until it's over.
- **The arrow is for phones held upright**, with the screen facing you or up. The sensors are fixed to the hardware, so there's no arrow on a tablet or other large screen, or while the window is wider than it is tall.
- Wherever there's no arrow, including the web and devices without a compass, the written directions are still there.

This added native modules (`expo-sensors` and `expo-keep-awake`), so development builds made before it need rebuilding.

## Ping Voyager

A simulation: **nothing is transmitted**. Open it from the Tonight tab. “Send ping” starts a countdown as long as a radio signal would take to reach Voyager 1, about 24 hours, and a local notification says when it arrives. One ping is in flight at a time, and it's kept on the phone.

The distance and signal time are NASA/JPL Horizons estimates from `/deep-space`, shown with their date. One more than 36 hours old is marked out of date. After seven days it's hidden and no ping can be sent. The arrival time is fixed when the ping is sent.

Without notification permission, and in a browser, a ping can still be sent but no alert comes. Without exact alarms on Android, the alert may be late.

## Home screen widget

On iOS and Android, a widget shows the next launch: the mission, the vehicle and provider where there's room, its status, and the day and time in the phone's time zone, never a countdown. A launch without a confirmed time shows only as much of the date as is known, a day being marked as UTC, until that day, month or quarter is over everywhere. Tapping it opens that launch.

What to expect:

- **It needs a development build** (`npx expo run:ios` or `npx expo run:android`). Expo Go has no widgets, and neither does the web. Adding this feature added native code, so development builds made before it need rebuilding. Signing an iOS build for a phone takes an Apple team that can create the app group that the app and the widget share.
- Until the app has loaded the schedule, the widget asks you to open it.
- The app writes the widget each time it loads a current schedule. While the app is closed, the background task fetches the schedule for it if it was last written over an hour ago. There's no telling whether a widget has been placed, so on phones the task is now always registered. With no bells or pass alerts on and no Voyager ping on its way, the system is asked to run it at most hourly rather than every 15 minutes. That slower pace is only set while the app is in use, so if the last of them ends with the app closed, the task stays at 15 minutes until the app is next opened.
- **On iOS the widget moves on by itself.** It's told in advance what to show as each listed time or date passes, and to mark the status "old data" an hour after the schedule was collected. With background refreshes often hours apart, it will show that often. A change to the schedule still has to be loaded by the app.
- **On Android it shows what was last written**, with the time the schedule was collected, so a launch can stay on it after its time until the next refresh.
- Background refresh is as best effort as it is for launch reminders, so either platform can be hours behind. On iOS there is none on the simulator, or after the app is swiped away.
- The small size on iOS leaves out the vehicle and provider. Android doesn't say how big a widget is, so it has one layout: make it two cells wide for the small size. A long mission name is cut to one line there. Large text settings can cut off the bottom lines.

## Check it

```sh
npm test
npm run typecheck
npm run lint
```

CI runs the same three on pull requests and pushes to `main`, then bundles the app for iOS and Android with `npx expo export`.

## Releases

When that passes on a push to `main`, CI publishes a GitHub release tagged `v<version>-build.<run number>`, taking the version from `expo.version` in `app.json`. The notes are generated by GitHub. A release marks a commit that passed CI; no app binaries are built or submitted to the stores.

### Launch Library 2 rollout

The last release on RocketLaunch.Live is `v1.0.0-build.26`. The first on Launch Library 2 is the release CI publishes for the commit that makes the switch. Both are version 1.0.0, so only the build number tells them apart. There is no runtime switch between the sources: see [Rolling back](#rolling-back).

What still depends on `/upcomingLaunches`, for retiring it:

- Builds up to `v1.0.0-build.26`, for everything about launches.
- Later builds, only on phones that still hold reminders saved by those. Once it's gone, their alerts pause after a day.
- A rollback of the switch.

## Configuration

The app talks to `https://api.spacebits.net` with no setup. To point it elsewhere, put these in `.env.local`:

| Variable              | Purpose                                |
| --------------------- | -------------------------------------- |
| `EXPO_PUBLIC_API_URL` | Base URL of the SpaceBits services API |
| `EXPO_PUBLIC_API_KEY` | Key sent with `/neo` requests          |

`EXPO_PUBLIC_` values are compiled into the app, where anyone can read them. Never put a secret in one. Restart `npx expo start` after changing them.

## Layout

| Path              | Contents                                  |
| ----------------- | ----------------------------------------- |
| `index.ts`        | Entry point: the router and the task      |
| `src/app/`        | Screens and navigation (expo-router)      |
| `src/components/` | Shared views                              |
| `src/api/`        | Response types and feed loading           |
| `src/lib/`        | Formatting, launch and reminder logic     |
| `src/lib/iss/`    | ISS trajectory, passes, alerts, pointing  |
| `src/reminders/`  | Saved bells, notifications and background |
| `src/iss/`        | Saved place, passes and pass alerts       |
| `src/voyager/`    | The saved Voyager ping and its alert      |
| `src/widget/`     | Home screen widget layouts and updates    |
| `__tests__/`      | Jest tests                                |

Launch schedule data and launch results are from [The Space Devs](https://thespacedevs.com/llapi)' Launch Library 2. Reminders saved by earlier builds are checked against [RocketLaunch.Live](https://www.rocketlaunch.live) until they're replaced or turned off.
