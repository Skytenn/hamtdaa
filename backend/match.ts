import { decode } from "@googlemaps/polyline-codec";
import { z } from "zod";
export const point = z.object({
  lat: z.number().min(41).max(53),
  lng: z.number().min(87).max(120),
  label: z.string().trim().min(1).max(120),
});
export type Point = z.infer<typeof point>;
export type Path = { from: Point; to: Point };
export type TrafficInterval = {
  startPolylinePointIndex?: number;
  endPolylinePointIndex: number;
  speed: "NORMAL" | "SLOW" | "TRAFFIC_JAM";
};
export type Route = Path & {
  traffic?: TrafficInterval[];
  staticSeconds?: number;
  legs: number[];
  line: string;
  meters: number;
  seconds: number;
};
export const minute = 60000;
export const departureOptions = [0, 5, 10, 15, 30] as const;
export const waitOptions = [5, 10, 15, 30] as const;
export function arrival(departAt: number, seconds: number, now = Date.now()) {
  return Math.max(now, departAt) + Math.ceil(seconds * 1000);
}
export function nearest(p: Point, line: number[][]) {
  let distance = Infinity,
    index = -1;
  const scale = 111195 * Math.cos((p.lat * Math.PI) / 180);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1],
      [c, d] = line[i];
    const x = (b - p.lng) * scale,
      y = (a - p.lat) * 111195,
      u = (d - b) * scale,
      v = (c - a) * 111195;
    const t = Math.max(0, Math.min(1, -(x * u + y * v) / (u * u + v * v || 1)));
    const m = Math.hypot(x + t * u, y + t * v);
    if (m < distance) {
      distance = m;
      index = i - 1 + t;
    }
  }
  return { distance, index };
}
export async function route(
  { from, to }: Path,
  via: Point[] = [],
  traffic = false,
): Promise<Route> {
  const waypoint = ({ lat, lng }: Point) => ({
    location: { latLng: { latitude: lat, longitude: lng } },
  });
  const res = await fetch(
    "https://routes.googleapis.com/directions/v2:computeRoutes",
    {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": process.env.ROUTES_KEY || "",
        "X-Goog-FieldMask":
          "routes.distanceMeters,routes.legs.duration,routes.duration,routes.polyline.encodedPolyline" +
          (traffic
            ? ",routes.staticDuration,routes.travelAdvisory.speedReadingIntervals"
            : ""),
      },
      body: JSON.stringify({
        origin: waypoint(from),
        destination: waypoint(to),
        intermediates: via.map(waypoint),
        travelMode: "DRIVE",
        ...(traffic
          ? {
              routingPreference: "TRAFFIC_AWARE",
              extraComputations: ["TRAFFIC_ON_POLYLINE"],
            }
          : {}),
        polylineQuality: "HIGH_QUALITY",
      }),
    },
  );
  const r = (await res.json()).routes?.[0];
  if (!r?.polyline?.encodedPolyline || !r.distanceMeters) {
    if (traffic) return route({ from, to }, via);
    throw Error("route");
  }
  return {
    from,
    to,
    line: String(r.polyline.encodedPolyline),
    ...(traffic
      ? {
          traffic: r.travelAdvisory?.speedReadingIntervals ?? [],
          staticSeconds: parseFloat(r.staticDuration),
        }
      : {}),
    legs: r.legs.map((leg: { duration: string }) => parseFloat(leg.duration)),
    meters: Number(r.distanceMeters),
    seconds: parseFloat(r.duration),
  };
}
export async function match(r: Route, p: Path, compute = route) {
  const line = decode(r.line),
    a = nearest(p.from, line),
    b = nearest(p.to, line);
  if (a.distance > 500 || b.distance > 1000 || a.index >= b.index) return null;
  const detour = await compute(r, [p.from, p.to]);
  const meters = Math.max(0, detour.meters - r.meters),
    seconds = Math.max(0, detour.seconds - r.seconds);
  const pickupSeconds = detour.legs[0];
  return meters <= 1000 && seconds <= 300 && Number.isFinite(pickupSeconds)
    ? { meters, seconds, pickupSeconds }
    : null;
}
