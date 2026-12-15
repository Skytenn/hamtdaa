import type { Point, Path } from "./match";
type Coord = Pick<Point, "lat" | "lng">;
export function rough({ lat, lng }: Coord) {
  return { lat: Math.round(lat * 660) / 660, lng: Math.round(lng * 460) / 460 };
}
export function geohash(p: Coord) {
  let hash = "",
    bits = 0;
  const low = [-180, -90],
    high = [180, 90],
    coords = [p.lng, p.lat];
  for (let i = 0; i < 40; i++) {
    const k = i % 2,
      mid = (low[k] + high[k]) / 2;
    bits = bits * 2;
    if (coords[k] >= mid) {
      bits++;
      low[k] = mid;
    } else high[k] = mid;
    if (i % 5 === 4) {
      hash += "0123456789bcdefghjkmnpqrstuvwxyz"[bits];
      bits = 0;
    }
  }
  return hash;
}
export function cells(center: Coord) {
  const set = new Set<string>();
  for (const lat of [-0.011, 0, 0.011])
    for (const lng of [-0.017, 0, 0.017])
      set.add(
        geohash({ lat: center.lat + lat, lng: center.lng + lng }).slice(0, 5),
      );
  return [...set];
}
export function distance(a: Coord, b: Coord) {
  return Math.round(
    111195 *
      Math.hypot(
        a.lat - b.lat,
        (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180),
      ),
  );
}
export type Post = { share: boolean; message: string; duration: number };
export function listing(path: Path, post?: Post) {
  if (!post?.share) return { share: false };
  const approximateLocation = rough(path.from),
    hash = geohash(approximateLocation);
  return {
    share: true,
    approximateLocation,
    geohash: hash,
    cell: hash.slice(0, 5),
    message: post.message,
    duration: post.duration,
    destinationName: path.to.label.split(",")[0].slice(0, 60),
    destinationCoordinates: rough(path.to),
  };
}
