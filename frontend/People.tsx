import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { CarFront, UserRound } from "lucide-react";
import { send, type Listing } from "./api";
import type { Point } from "../backend/match";

export function useDiscovery(center: Point | undefined, identity: string) {
  const [items, set] = useState<Listing[]>([]),
    [status, info] = useState("");
  useEffect(() => {
    set([]);
    if (!center) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        if (document.hidden) return;
        const res = await send("discover", { center }, abort.signal);
        if (!res.ok || !res.body) throw Error();
        const reader = res.body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        let data = "";
        while (!abort.signal.aborted) {
          const part = await reader.read();
          if (part.done) break;
          data += part.value;
          const lines = data.split("\n");
          data = lines.pop() ?? "";
          for (const line of lines) {
            const response = JSON.parse(line);
            if (!response.items) throw Error();
            if (!abort.signal.aborted) {
              set(response.items);
              info("");
            }
          }
        }
      } catch {
        if (!abort.signal.aborted) {
          set([]);
          info("Холболтыг сэргээж байна…");
        }
      } finally {
        if (!abort.signal.aborted)
          timer = setTimeout(load, document.hidden ? 5000 : 3000);
      }
    };
    void load();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [center, identity]);
  return { items, status };
}
type Group = { x: number; y: number; posts: Listing[] };
export function People({
  map,
  current,
  posts,
  choose,
}: {
  map: google.maps.Map;
  current?: Point;
  posts: Listing[];
  choose: (ids: string[]) => void;
}) {
  const [view, set] = useState<{ pane: Element; groups: Group[] }>();
  const latest = useRef(choose);
  useEffect(() => {
    latest.current = choose;
  }, [choose]);
  const key = JSON.stringify(posts);
  useEffect(() => {
    let live = true;
    const items: Listing[] = JSON.parse(key);
    class Markers extends google.maps.OverlayView {
      onAdd() {
        google.maps.OverlayView.preventMapHitsFrom(container);
        this.getPanes()?.overlayMouseTarget.appendChild(container);
      }
      draw() {
        if (!live) return;
        const groups: Group[] = [];
        const here =
          current &&
          this.getProjection().fromLatLngToDivPixel(
            new google.maps.LatLng(current),
          );
        for (const post of items) {
          const pixel = this.getProjection().fromLatLngToDivPixel(
            new google.maps.LatLng(post.location),
          );
          if (!pixel) continue;
          // Leave the GPS dot and its touch target visible at low zoom.
          if (
            here &&
            Math.abs(pixel.x - here.x) < 72 &&
            Math.abs(pixel.y - here.y) < 65
          ) {
            pixel.x = here.x + (pixel.x < here.x ? -74 : 74);
          }
          const group = groups.find(
            (g) => Math.abs(g.x - pixel.x) < 98 && Math.abs(g.y - pixel.y) < 75,
          );
          if (group) group.posts.push(post);
          else groups.push({ x: pixel.x, y: pixel.y, posts: [post] });
        }
        set({ pane: container, groups });
      }
      onRemove() {
        container.remove();
      }
    }
    const container = document.createElement("div"),
      overlay = new Markers();
    overlay.setMap(map);
    return () => {
      live = false;
      overlay.setMap(null);
    };
  }, [map, key, current]);
  return view
    ? createPortal(
        view.groups.map(({ x, y, posts }) => {
          const p = posts[0],
            driver = p.role === "driver",
            multi = posts.length > 1;
          return (
            <button
              type="button"
              key={p.id}
              style={{ left: x, top: y }}
              className={
                "person-pin " +
                (multi ? "cluster" : p.role) +
                (posts.some((x) => x.matched) ? " same-way" : "")
              }
              onClick={() => latest.current(posts.map((x) => x.id))}
              aria-label={
                multi ? posts.length + " хүн" : p.name + " · " + p.label
              }
            >
              <span>
                {multi ? (
                  posts.length
                ) : driver ? (
                  <CarFront size={23} />
                ) : (
                  <UserRound size={22} />
                )}
              </span>
              <b>{multi ? "Ойр байгаа" : p.label}</b>
            </button>
          );
        }),
        view.pane,
      )
    : null;
}
