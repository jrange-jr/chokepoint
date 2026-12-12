const ALLOWED_ORIGINS = [
  "https://chokepoint-jr.vercel.app",
  "https://chokepoint-tau.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

export function getLiveBridgeCorsHeaders(origin) {
  if (origin !== undefined && origin !== null && (typeof origin !== "string" || !ALLOWED_ORIGINS.includes(origin))) {
    return null;
  }
  return {
    ...(typeof origin === "string" && origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  };
}