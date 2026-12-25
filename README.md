# SpaceBits mobile

An Expo (React Native) app for [SpaceBits](https://www.spacebits.net): upcoming rocket launches with a countdown, near-Earth asteroids, and the people in space right now.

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

## Check it

```sh
npm test
npm run typecheck
npm run lint
```

CI runs the same three on pull requests and pushes to `main`.

## Configuration

The app talks to `https://api.spacebits.net` with no setup. To point it elsewhere, put these in `.env.local`:

| Variable              | Purpose                                |
| --------------------- | -------------------------------------- |
| `EXPO_PUBLIC_API_URL` | Base URL of the SpaceBits services API |
| `EXPO_PUBLIC_API_KEY` | Key sent with `/neo` requests          |

`EXPO_PUBLIC_` values are compiled into the app, where anyone can read them. Never put a secret in one. Restart `npx expo start` after changing them.

## Layout

| Path              | Contents                             |
| ----------------- | ------------------------------------ |
| `src/app/`        | Screens and navigation (expo-router) |
| `src/components/` | Shared views                         |
| `src/api/`        | Response types and feed loading      |
| `src/lib/`        | Formatting and launch logic          |
| `__tests__/`      | Jest tests                           |

Launch data is provided by [RocketLaunch.Live](https://www.rocketlaunch.live).
