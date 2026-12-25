export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "https://api.spacebits.net";

// Only /neo requires a key. Anything bundled into an app can be extracted from it, so this
// identifies the client for the usage plan and must never guard anything private.
export const API_KEY = process.env.EXPO_PUBLIC_API_KEY ?? "9Qr0KgdEeX8HJtutvYnXh1kzPez4JeED3CBMJDJe";

export const WEB_URL = "https://www.spacebits.net";
