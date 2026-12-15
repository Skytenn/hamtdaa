import { People } from "./People";
import type { Listing } from "./api";
import { decode } from "@googlemaps/polyline-codec";
import { api, errorText, type Person } from "./api";
import { useMemo, useEffect, useRef, useState } from "react";
import {
  LocateFixed,
  MapPin,
  Circle,
  MapPinned,
  RefreshCw,
} from "lucide-react";
import type { Point, TrafficInterval } from "../backend/match";
let loader: Promise<void>;
const key = process.env.NEXT_PUBLIC_MAPS_KEY;
function maps() {
  return (loader ??= new Promise((resolve, reject) => {
    if (!key) return reject();
    const script = document.createElement("script");
    script.src =
      "https://maps.googleapis.com/maps/api/js?libraries=places&language=mn&region=MN&key=" +
      encodeURIComponent(key);
    script.onload = () => resolve();
    script.onerror = () => reject();
    document.head.appendChild(script);
  }));
}
export async function locationName(center: google.maps.LatLngLiteral) {
  await maps();
  const { Place, SearchNearbyRankPreference } =
    (await google.maps.importLibrary("places")) as google.maps.PlacesLibrary;
  const { places } = await Place.searchNearby({
    fields: ["displayName", "location", "addressComponents"],
    locationRestriction: { center, radius: 350 },
    rankPreference: SearchNearbyRankPreference.DISTANCE,
    maxResultCount: 5,
    language: "mn",
    region: "MN",
  });
  const first = places.find((p) => p.displayName && p.location);
  if (!first?.location) return "";
  const distance =
    111195 *
    Math.hypot(
      first.location.lat() - center.lat,
      (first.location.lng() - center.lng) *
        Math.cos((center.lat * Math.PI) / 180),
    );
  if (distance <= 40) return first.displayName!;
  const street = places
    .flatMap((p) => p.addressComponents ?? [])
    .find((c) => c.types.includes("route"))?.longText;
  return (street || first.displayName) + " орчим";
}
function blueDot(position: Point) {
  class LocationOverlay extends google.maps.OverlayView {
    node = document.createElement("button");
    onAdd() {
      this.node.className = "location-dot";
      this.node.type = "button";
      this.node.onclick = () => {
        const map = this.getMap();
        if (map instanceof google.maps.Map) {
          map.panTo(position);
          map.setZoom(Math.max(map.getZoom() ?? 14, 16));
        }
      };
      google.maps.OverlayView.preventMapHitsFrom(this.node);
      this.node.setAttribute("aria-label", "Миний байршил");
      this.getPanes()?.overlayMouseTarget.appendChild(this.node);
    }
    draw() {
      const pixel = this.getProjection().fromLatLngToDivPixel(
        new google.maps.LatLng(position),
      );
      if (pixel) {
        this.node.style.left = pixel.x + "px";
        this.node.style.top = pixel.y + "px";
      }
    }
    onRemove() {
      this.node.remove();
    }
  }
  return new LocationOverlay();
}
type Directions = {
  line: string;
  meters: number;
  seconds: number;
  traffic?: TrafficInterval[];
  staticSeconds?: number;
};
export function MapView({
  from,
  to,
  current,
  via,
  people,
  select,
  recenter,
  passengers = false,
  discover,
  choose,
  onPoint,
}: {
  discover?: Listing[];
  choose?: (ids: string[]) => void;
  onPoint?: (p: Point) => void;
  people?: Person[];
  select?: (id: string) => void;
  recenter?: () => void;
  passengers?: boolean;
  via?: Point[];
  from?: Point;
  to?: Point;
  current?: Point;
}) {
  const keyPath =
    from && to ? JSON.stringify({ from, to, via: via ?? [] }) : "";
  const [summary, setSummary] = useState<{
    key: string;
    result?: Directions;
    error?: string;
  }>();
  const [retry, again] = useState(0);
  const result = summary?.key === keyPath ? summary.result : undefined;
  const delay = result?.staticSeconds
    ? Math.max(0, Math.round((result.seconds - result.staticSeconds) / 60))
    : 0;
  const message = summary?.key === keyPath ? summary.error : undefined;
  const line = useMemo(
    () =>
      result ? decode(result.line).map(([lat, lng]) => ({ lat, lng })) : [],
    [result],
  );
  useEffect(() => {
    if (!keyPath) return;
    let live = true;
    const { from, to, via } = JSON.parse(keyPath);
    const task = setTimeout(() => {
      api<Directions>("route", { path: { from, to }, via })
        .then((result) => {
          if (live) setSummary({ key: keyPath, result });
        })
        .catch((err) => {
          if (live) setSummary({ key: keyPath, error: errorText(err) });
        });
    }, 150);
    return () => {
      live = false;
      clearTimeout(task);
    };
  }, [keyPath, retry]);
  const geometry = JSON.stringify({
    from,
    to,
    current,
    via,
    isGps: !!current && current === from,
  });
  const stable = useMemo(
    () =>
      JSON.parse(geometry) as {
        from?: Point;
        to?: Point;
        current?: Point;
        via?: Point[];
        isGps: boolean;
      },
    [geometry],
  );
  const [ready, bind] = useState<google.maps.Map>();
  useEffect(() => {
    if (!ready || !onPoint) return;
    const listener = ready.addListener(
      "click",
      (e: google.maps.MapMouseEvent) => {
        if (e.latLng) onPoint({ ...e.latLng.toJSON(), label: "Сонгосон цэг" });
      },
    );
    return () => listener.remove();
  }, [ready, onPoint]);
  const discovery = !!discover;
  const instance = useRef<google.maps.Map | null>(null);
  const baseBounds = useRef<google.maps.LatLngBounds | null>(null);
  const matchBounds = useRef<google.maps.LatLngBounds | null>(null);
  const div = useRef<HTMLDivElement>(null),
    [failed, fail] = useState(!key);
  useEffect(() => {
    const element = div.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const bounds = matchBounds.current ?? baseBounds.current;
        if (bounds && element.clientHeight >= 200)
          instance.current?.fitBounds(bounds, {
            top: 86,
            right: 56,
            bottom: 90,
            left: 42,
          });
      }, 130);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    let live = true;
    const { from, to, current, via, isGps } = stable;
    const layers: (
      google.maps.Marker | google.maps.OverlayView | google.maps.Polyline
    )[] = [];
    maps()
      .then(() => {
        if (!div.current || !live) return;
        const center = from || current || to || { lat: 47.918, lng: 106.917 };
        const map = (instance.current ??= new google.maps.Map(div.current, {
          center,
          zoom: 14,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: "greedy",
          clickableIcons: false,
        }));
        bind(map);
        const bounds = new google.maps.LatLngBounds();
        if (current) {
          const dot = blueDot(current);
          dot.setMap(map);
          layers.push(dot);
        }
        for (const p of [from, to])
          if (p) {
            bounds.extend(p);
            if (p === from && isGps) continue;
            layers.push(
              new google.maps.Marker({
                map,
                position: p,
                title: p.label,
                label: p === from ? "A" : "B",
              }),
            );
          }
        if (from && to) {
          for (const pt of line) bounds.extend(pt);
          const style = getComputedStyle(div.current);
          if (line.length) {
            for (const [token, width] of [
              ["--route-border", 9],
              ["--route-blue", 5],
            ] as const) {
              layers.push(
                new google.maps.Polyline({
                  map,
                  path: line,
                  strokeColor: style.getPropertyValue(token).trim(),
                  strokeWeight: width,
                  zIndex: 12 - width,
                  clickable: false,
                }),
              );
            }
          }
          for (const interval of result?.traffic ?? []) {
            if (interval.speed !== "SLOW" && interval.speed !== "TRAFFIC_JAM")
              continue;
            const path = line.slice(
              interval.startPolylinePointIndex ?? 0,
              interval.endPolylinePointIndex + 1,
            );
            if (path.length < 2) continue;
            layers.push(
              new google.maps.Polyline({
                map,
                path,
                zIndex: 10,
                strokeWeight: 6,
                strokeColor: style
                  .getPropertyValue(
                    interval.speed === "TRAFFIC_JAM" ? "--jam" : "--slow",
                  )
                  .trim(),
                clickable: false,
              }),
            );
          }
          for (const [i, point] of (via ?? []).entries()) {
            bounds.extend(point);
            layers.push(
              new google.maps.Marker({
                map,
                position: point,
                title: i + 1 + ". " + point.label,
                icon: {
                  path: google.maps.SymbolPath.CIRCLE,
                  scale: 6,
                  fillColor: style.getPropertyValue("--white").trim(),
                  fillOpacity: 1,
                  strokeColor: style.getPropertyValue("--route-border").trim(),
                  strokeWeight: 3,
                },
              }),
            );
          }
          baseBounds.current = bounds;
          map.fitBounds(bounds, { top: 74, right: 56, bottom: 90, left: 42 });
        } else {
          baseBounds.current = null;
          map.setCenter(center);
          map.setZoom(
            discovery ? 14 : current && (isGps || center === current) ? 16 : 14,
          );
        }
      })
      .catch(() => fail(true));
    return () => {
      live = false;
      layers.forEach((layer) => layer.setMap(null));
    };
  }, [stable, line, result, discovery]);
  const pins = JSON.stringify(
    (people ?? [])
      .filter((p) => p.area)
      .map((p) => ({ id: p.id, area: p.area })),
  );
  const selectRef = useRef(select);
  useEffect(() => {
    selectRef.current = select;
  }, [select]);
  useEffect(() => {
    let live = true;
    const overlays: google.maps.OverlayView[] = [];
    matchBounds.current = null;
    if (pins === "[]") return;
    maps()
      .then(() => {
        const map = instance.current;
        if (!live || !map) return;
        const matches = JSON.parse(pins) as {
          id: string;
          area: NonNullable<Person["area"]>;
        }[];
        const grouped = new Map<
          string,
          {
            position: google.maps.LatLngLiteral;
            ids: string[];
            numbers: number[];
            end: boolean;
          }
        >();
        const bounds = new google.maps.LatLngBounds();
        if (stable.from) bounds.extend(stable.from);
        if (stable.to) bounds.extend(stable.to);
        for (const p of line) bounds.extend(p);
        for (const [i, p] of matches.entries())
          for (const side of ["from", "to"] as const) {
            const position = p.area[side],
              k = JSON.stringify(position);
            const group = grouped.get(k) ?? {
              position,
              ids: [],
              numbers: [],
              end: side === "to",
            };
            if (!group.ids.includes(p.id)) {
              group.ids.push(p.id);
              group.numbers.push(i + 1);
            }
            grouped.set(k, group);
            bounds.extend(position);
          }
        for (const g of grouped.values()) {
          class Pin extends google.maps.OverlayView {
            el = document.createElement("button");
            onAdd() {
              const el = this.el;
              el.className = "match-pin" + (g.end ? " destination" : "");
              el.type = "button";
              const label =
                (passengers ? "Зорчигч" : "Жолооч") +
                " " +
                g.numbers.join(", ") +
                " · " +
                (g.end ? "Очих" : "Эхлэх") +
                " бүс";
              el.title = label;
              el.setAttribute("aria-label", label);
              const badge = document.createElement("span");
              badge.textContent =
                (g.end ? "B" : "A") +
                g.numbers[0] +
                (g.ids.length > 1 ? " +" + (g.ids.length - 1) : "");
              el.appendChild(badge);
              let index = 0;
              el.onclick = () => {
                selectRef.current?.(g.ids[index++ % g.ids.length]);
                if (!selectRef.current) map?.panTo(g.position);
              };
              google.maps.OverlayView.preventMapHitsFrom(el);
              this.getPanes()?.overlayMouseTarget.appendChild(el);
            }
            draw() {
              const px = this.getProjection().fromLatLngToDivPixel(
                new google.maps.LatLng(g.position),
              );
              if (px) {
                this.el.style.left = px.x + "px";
                this.el.style.top = px.y + "px";
              }
            }
            onRemove() {
              this.el.remove();
            }
          }
          const pin = new Pin();
          pin.setMap(map);
          overlays.push(pin);
        }
        if (line.length) {
          matchBounds.current = bounds;
          map.fitBounds(bounds, { top: 88, right: 55, bottom: 90, left: 42 });
        }
      })
      .catch(() => fail(true));
    return () => {
      live = false;
      overlays.forEach((pin) => pin.setMap(null));
    };
  }, [pins, passengers, line, stable]);
  return (
    <div className="map">
      {failed ? (
        <div className="notice">
          <MapPinned />{" "}
          {key
            ? "Газрын зураг ачаалагдсангүй"
            : "Газрын зургийн түлхүүр тохируулаагүй"}
        </div>
      ) : (
        <>
          <div ref={div} className="h-full" />
          {ready && discover && choose && (
            <People
              current={stable.current}
              map={ready}
              posts={discover}
              choose={choose}
            />
          )}
          {recenter && (
            <button
              className="recenter"
              aria-label="Байршил руу төвлөрөх"
              onClick={() => {
                if (current && instance.current) {
                  instance.current.panTo(current);
                  instance.current.setZoom(16);
                } else recenter();
              }}
            >
              <LocateFixed size={21} />
            </button>
          )}
          {keyPath && (
            <div className="route-summary" role="status" aria-live="polite">
              {result ? (
                <>
                  <div>
                    <strong>
                      {Math.max(1, Math.ceil(result.seconds / 60))} мин
                    </strong>{" "}
                    ·{" "}
                    {result.meters < 1000
                      ? result.meters + " м"
                      : (result.meters / 1000).toFixed(1) + " км"}
                    {result.traffic?.length ? (
                      <small className="traffic-note">
                        {delay > 0
                          ? "Түгжрэл +" + delay + " мин"
                          : "Замын ачаалал тооцсон"}
                      </small>
                    ) : (
                      <small className="traffic-note">
                        Ачааллын мэдээлэлгүй
                      </small>
                    )}
                  </div>
                  <button
                    type="button"
                    className="refresh-route"
                    title="Замын ачаалал шинэчлэх"
                    aria-label="Замын ачаалал шинэчлэх"
                    onClick={() => {
                      setSummary(undefined);
                      again((n) => n + 1);
                    }}
                  >
                    <RefreshCw size={17} />
                  </button>
                </>
              ) : message ? (
                <button
                  type="button"
                  title={message}
                  onClick={() => {
                    setSummary(undefined);
                    again((n) => n + 1);
                  }}
                >
                  Зам олдсонгүй · Дахин оролдох
                </button>
              ) : (
                "Зам тооцоолж байна…"
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function Place({
  origin,
  display,
  caption,
  value,
  set,
  gps,
  onEdit,
}: {
  onEdit?: () => void;
  origin?: boolean;
  display?: string;
  caption?: string;
  value?: Point;
  set: (p?: Point) => void;
  gps?: () => void;
}) {
  const [focused, focus] = useState(false);
  const full = display || value?.label;
  const [query, type] = useState(""),
    [items, show] = useState<google.maps.places.PlacePrediction[]>([]),
    [message, msg] = useState("");
  useEffect(() => {
    if (value || query.trim().length < 2) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        await maps();
        const res =
          await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(
            { input: query, includedRegionCodes: ["mn"], language: "mn" },
          );
        if (live) {
          show(
            res.suggestions.flatMap((s) =>
              s.placePrediction ? [s.placePrediction] : [],
            ),
          );
          msg(res.suggestions.length ? "" : "Газар олдсонгүй");
        }
      } catch {
        if (live) msg("Газрын хайлт боломжгүй байна.");
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, value]);
  return (
    <div className="relative">
      <label className="field">
        {origin ? <Circle size={17} /> : <MapPin size={21} />}
        <input
          aria-label={caption ?? (origin ? "Миний байршил" : "Очих газар")}
          placeholder={caption ?? (origin ? "Миний байршил" : "Очих газар")}
          value={full ? (focused ? full : full.split(",")[0]) : query}
          title={display || value?.label}
          onFocus={(e) => {
            focus(true);
            onEdit?.();
            const target = e.target;
            requestAnimationFrame(() => target.select());
          }}
          onBlur={() => focus(false)}
          onChange={(e) => {
            type(e.target.value);
            set();
            show([]);
            msg("");
          }}
        />
      </label>
      {gps && (
        <button
          type="button"
          className="gps"
          aria-label="GPS ашиглах"
          onClick={() => {
            type("");
            show([]);
            msg("");
            gps();
          }}
        >
          <LocateFixed size={20} />
        </button>
      )}
      {focused && full && <small className="full-address">{full}</small>}
      {!value && message && <small>{message}</small>}
      {!value && items.length > 0 && (
        <div className="options">
          {items.map((i) => (
            <button
              key={i.placeId}
              onClick={async () => {
                try {
                  const place = i.toPlace();
                  await place.fetchFields({ fields: ["location"] });
                  if (!place.location) throw Error();
                  set({
                    ...place.location.toJSON(),
                    label: i.text.toString().slice(0, 120),
                  });
                  show([]);
                } catch {
                  msg("Байршил олдсонгүй.");
                }
              }}
            >
              {i.text.toString()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
