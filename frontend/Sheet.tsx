import { useEffect, useRef, type ReactNode } from "react";
import { ChevronUp, ChevronDown } from "lucide-react";
export type SheetState = "collapsed" | "default" | "expanded";
export function Sheet({
  enabled,
  state,
  change,
  busy,
  children,
}: {
  enabled: boolean;
  state: SheetState;
  change: (s: SheetState) => void;
  busy: boolean;
  children: ReactNode;
}) {
  const drag = useRef({ y: 0, height: 0, moved: false });
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!enabled) return;
    const viewport = window.visualViewport;
    const shell = frame.current?.closest<HTMLElement>(".shell");
    if (!shell || !viewport) return;
    const resize = () => {
      shell.classList.toggle(
        "keyboard",
        window.innerHeight - viewport.height > 100,
      );
      if (window.innerWidth >= 800) change("default");

      shell.style.setProperty(
        "--vh",
        Math.min(window.innerHeight, viewport.height) + "px",
      );
      shell.style.setProperty("--offset", viewport.offsetTop + "px");
      if (
        window.innerHeight - viewport.height > 100 &&
        document.activeElement instanceof HTMLInputElement
      ) {
        change("expanded");
        requestAnimationFrame(() =>
          document.activeElement?.scrollIntoView({ block: "nearest" }),
        );
      }
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      shell.classList.remove("keyboard");
      shell.style.removeProperty("--vh");
      shell.style.removeProperty("--offset");
    };
  }, [enabled, change]);
  useEffect(() => {
    if (state !== "expanded")
      frame.current?.querySelector("fieldset")?.scrollTo(0, 0);
  }, [state]);
  const form = (
    <fieldset
      disabled={busy}
      className="panel stack"
      inert={enabled && state === "collapsed"}
    >
      {children}
    </fieldset>
  );
  if (!enabled) return form;
  function snap(dir: number) {
    const states: SheetState[] = ["collapsed", "default", "expanded"];
    change(states[Math.max(0, Math.min(2, states.indexOf(state) + dir))]);
  }
  return (
    <div className="sheet" ref={frame}>
      <button
        type="button"
        className="handle"
        aria-label={state === "collapsed" ? "Форм нээх" : "Форм хураах"}
        aria-expanded={state !== "collapsed"}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            y: e.clientY,
            height: frame.current!.offsetHeight,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const delta = drag.current.y - e.clientY;
          if (Math.abs(delta) > 6) {
            drag.current.moved = true;
            frame.current!.style.height =
              "clamp(48px," + (drag.current.height + delta) + "px, 85%)";
          }
        }}
        onPointerUp={(e) => {
          frame.current!.style.height = "";
          const dy = drag.current.y - e.clientY;
          if (Math.abs(dy) > 28) snap(dy > 0 ? 1 : -1);
        }}
        onPointerCancel={() => {
          frame.current!.style.height = "";
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            snap(e.key === "ArrowUp" ? 1 : -1);
          }
        }}
        onClick={(e) => {
          if (!e.detail || !drag.current.moved)
            change(state === "default" ? "collapsed" : "default");
        }}
      >
        <span />
        {state === "collapsed" ? (
          <ChevronUp size={18} />
        ) : (
          <ChevronDown size={18} />
        )}
      </button>
      {form}
    </div>
  );
}
