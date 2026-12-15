import { useEffect, useState } from "react";
import {
  CarFront,
  Footprints,
  UserRound,
  Plus,
  Clock3,
  ChevronLeft,
  X,
  CheckCircle2,
  Pencil,
  MapPin,
} from "lucide-react";
import { api, type Me, type Person, type Listing } from "./api";
import { MapView, Place, locationName } from "./Map";
import { useDiscovery } from "./People";
import { Sheet, type SheetState } from "./Sheet";
import type { Point } from "../backend/match";
import { Button } from "./Button";
import type { Act } from "./Rides";

type Props = {
  from?: Point;
  current?: Point;
  address: string;
  gps: () => void;
  setFrom: (p?: Point) => void;
  me: Me;
  now: number;
  act: Act;
  state: SheetState;
  change: (s: SheetState) => void;
  busy: boolean;
  error: string;
  notice: string;
  clear: () => void;
  trips: () => void;
};
const roles = ["Бүгд", "Жолооч", "Зорчигч"];
const label = (p: Listing) => (p.role === "driver" ? "Жолооч" : "Зорчигч");
export function Discovery({
  from,
  current,
  address,
  gps,
  setFrom,
  me,
  now,
  act,
  state,
  change,
  busy,
  error,
  notice,
  clear,
  trips,
}: Props) {
  const [filter, filterBy] = useState(0),
    [ids, choose] = useState<string[]>([]),
    [panel, open] = useState<"post" | "position" | "card" | "">("");
  const [drive, mode] = useState(false),
    [to, end] = useState<Point>(),
    [minutes, duration] = useState(15),
    [seats, count] = useState(1);
  const [text, write] = useState<string>(),
    [share, allow] = useState(false),
    [consent, agree] = useState(false),
    [matched, mark] = useState<string[]>([]);
  const active = me.rows?.find(
    (r) =>
      r.state === "started" ||
      (["pending", "accepted", "open"].includes(r.state) && r.expires > now),
  );
  const { items, status } = useDiscovery(from, me.name ?? "");
  const visible = items
    .filter((p) => p.expires > now && (!filter || roles[filter] === label(p)))
    .map((p) => ({ ...p, matched: matched.includes(p.id) }));
  const selected = visible.filter((p) => ids.includes(p.id)),
    person = selected.length === 1 ? selected[0] : undefined;
  const title = to?.label.split(",")[0] ?? "";
  const message =
    text ??
    (title
      ? drive
        ? title + " руу явна. Хамт явах хүн байна уу?"
        : "Хамт " + title + " явах хүн байна уу?"
      : "");
  const position = active?.mapPath?.from ?? from;
  const destination = active?.mapPath?.to ?? to;
  const role = active?.asDriver ?? drive;
  const candidates = items
    .filter(
      (x) => x.expires > now && x.role === (role ? "passenger" : "driver"),
    )
    .map((x) => x.id)
    .join(",");
  useEffect(() => {
    const saved = Number(localStorage.getItem("waitMinutes"));
    if ([5, 10, 15, 30].includes(saved)) duration(saved);
  }, []);
  useEffect(() => {
    mark([]);
    if (!position || !destination || !candidates) return;
    let live = true;
    const query =
      active?.state === "open"
        ? role
          ? "find"
          : "nearby"
        : !role
          ? "search"
          : "";
    if (!query) return;
    const load = () =>
      api<Person[]>(
        query,
        query === "search"
          ? { path: { from: position, to: destination }, wait: minutes }
          : { id: active?.id },
      )
        .then((rows) => {
          if (live) mark(rows.map((p) => p.id));
        })
        .catch(() => {
          if (live) mark([]);
        });
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [
    position,
    destination,
    candidates,
    role,
    active?.id,
    active?.state,
    minutes,
  ]);
  function show(type: typeof panel, ids: string[] = []) {
    clear();
    open(type);
    choose(ids);
    change("default");
  }
  function place(p: Point) {
    setFrom(p);
    if (panel !== "post") show("");
    else change("default");
  }
  const short =
    from && from === current ? address || "Миний байршил" : from?.label;
  return (
    <>
      <MapView
        current={current}
        from={from}
        to={to}
        discover={visible}
        choose={(ids) => show("card", ids)}
        recenter={gps}
        onPoint={(p) => {
          if (panel === "post" && from) {
            end({ ...p, label: "Сонгосон газар" });
            write(undefined);
            void locationName(p)
              .then((name) => {
                if (name)
                  end((old) =>
                    old?.lat === p.lat && old.lng === p.lng
                      ? { ...p, label: name }
                      : old,
                  );
              })
              .catch(() => {});
            change("default");
          } else place(p);
        }}
      />
      <div className="near-filters" aria-label="Ойр байгаа хүмүүс">
        {roles.map((name, i) => (
          <button
            key={i}
            aria-pressed={filter === i}
            onClick={() => {
              filterBy(i);
              if (panel === "card") show("");
            }}
          >
            {i === 1 ? (
              <CarFront size={17} />
            ) : i === 2 ? (
              <UserRound size={16} />
            ) : null}
            {name}
          </button>
        ))}
      </div>
      {!panel ? (
        <div className="near-dock">
          {(error || notice || status) && (
            <small role="status">{error || notice || status}</small>
          )}
          <button className="area-control" onClick={() => show("position")}>
            <MapPin size={17} />
            <span>{short || "Байршил сонгох"}</span>
            <b>1 км · {visible.length} хүн</b>
          </button>
          <Button
            onClick={() =>
              active ? trips() : show(from ? "post" : "position")
            }
          >
            {active ? (
              <>
                <CheckCircle2 size={19} />
                Миний зорчилт
              </>
            ) : (
              <>
                <Plus size={20} />
                Чиглэлээ нийтлэх
              </>
            )}
          </Button>
        </div>
      ) : (
        <Sheet enabled state={state} change={change} busy={busy}>
          <div className="near-title">
            <b>
              {panel === "post"
                ? "Чиглэлээ нийтлэх"
                : panel === "position"
                  ? "Эхлэх цэг"
                  : "Ойр байгаа хүмүүс"}
            </b>
            <button aria-label="Хаах" onClick={() => show("")}>
              <X size={20} />
            </button>
          </div>
          {(error || notice) && <small role="status">{error || notice}</small>}
          {panel === "position" && (
            <>
              <div className="places">
                <Place
                  origin
                  value={from}
                  display={from && from === current ? address : undefined}
                  onEdit={() => change("expanded")}
                  set={(p) => (p ? place(p) : setFrom())}
                  gps={() => {
                    gps();
                    show("");
                  }}
                />
              </div>
              <small>Газрын зураг дээр дарж цэг сонгож болно.</small>
              {from && (
                <Button onClick={() => show("post")}>Чиглэлээ нийтлэх</Button>
              )}
            </>
          )}
          {panel === "post" && (
            <>
              <div className="switch">
                {["Зорчигч", "Жолооч"].map((s, i) => (
                  <button
                    key={s}
                    aria-pressed={drive === !!i}
                    onClick={() => {
                      mode(!!i);
                      write(undefined);
                    }}
                  >
                    {i ? <CarFront size={19} /> : <Footprints size={19} />}
                    {s}
                  </button>
                ))}
              </div>
              <button className="origin-link" onClick={() => show("position")}>
                <MapPin size={17} />
                {short || "Эхлэх цэг сонгох"}
                <Pencil size={15} />
              </button>
              <div className="places">
                <Place
                  value={to}
                  set={(p) => {
                    end(p);
                    write(undefined);
                    if (p) change("default");
                  }}
                  onEdit={() => change("expanded")}
                />
              </div>
              <div className="preferences">
                <label>
                  <Clock3 size={17} />
                  Хугацаа
                  <select
                    aria-label="Хугацаа"
                    value={minutes}
                    onChange={(e) => {
                      duration(+e.target.value);
                      localStorage.setItem("waitMinutes", e.target.value);
                    }}
                  >
                    {[5, 10, 15, 30].map((m) => (
                      <option key={m} value={m}>
                        {m} мин
                      </option>
                    ))}
                  </select>
                </label>
                {drive && (
                  <label>
                    Суудал
                    <select
                      aria-label="Сул суудал"
                      value={seats}
                      onChange={(e) => count(+e.target.value)}
                    >
                      {Array.from(
                        { length: (me.capacity ?? 9) - 1 },
                        (_, i) => (
                          <option key={i}>{i + 1}</option>
                        ),
                      )}
                    </select>
                  </label>
                )}
              </div>
              {to && (
                <input
                  maxLength={140}
                  aria-label="Нийтлэлийн текст"
                  value={message}
                  onChange={(e) => write(e.target.value)}
                  placeholder="Нийтлэлийн текст"
                />
              )}
              <label className="permission">
                <input
                  type="checkbox"
                  checked={share}
                  onChange={(e) => allow(e.target.checked)}
                />
                Нэр, чиглэл, ойролцоо байршлаа харуулахыг зөвшөөрнө.
              </label>
              {!me.name && !drive && (
                <label className="permission">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => agree(e.target.checked)}
                  />
                  Би 18 нас хүрсэн. Зочны мэдээлэл, зорчилтыг хадгалахыг
                  зөвшөөрнө.
                </label>
              )}
              <Button
                disabled={
                  !from ||
                  !to ||
                  !share ||
                  (!drive && !me.name && !consent) ||
                  message.trim().length < 2
                }
                onClick={() =>
                  act(drive ? "publish" : "request", {
                    path: { from, to },
                    seats,
                    post: { share, message, duration: minutes },
                    ...(consent ? { consent: true } : {}),
                  })
                }
              >
                Нийтлэх
              </Button>
            </>
          )}
          {panel === "card" &&
            (!selected.length ? (
              <small>Нийтлэл хаагдсан байна.</small>
            ) : !person ? (
              selected.map((p) => (
                <button
                  className="near-row"
                  key={p.id}
                  onClick={() => choose([p.id])}
                >
                  <b>{p.name}</b> · {label(p)} → {p.label}
                </button>
              ))
            ) : (
              <>
                <div className="near-row">
                  <b>{person.name}</b> · {label(person)} · ≈{" "}
                  {person.meters || 100} м
                </div>
                <div className="near-place">
                  <MapPin size={17} />
                  {person.label}
                  {person.matched && <b>Чиглэл таарсан</b>}
                </div>
                <p>“{person.message}”</p>
                <small>
                  {Math.max(0, Math.floor((now - person.at) / 60000)) ||
                    "Дөнгөж сая"}
                  {now - person.at >= 60000 ? " мин өмнө" : ""}
                  {person.role === "driver" &&
                    " · Баталгаажсан · " + person.seats + " суудал"}
                </small>
                <Button
                  disabled={!position}
                  onClick={() =>
                    act("connect", {
                      role: person.role,
                      id: person.id,
                      wait: minutes,
                      path: {
                        from: position,
                        to: destination ?? {
                          ...person.destination,
                          label: person.label,
                        },
                      },
                    })
                  }
                >
                  Холбогдох
                </Button>
                <div className="near-safety">
                  <button
                    onClick={() => {
                      const value = prompt("Гомдлоо бичнэ үү");
                      if (value)
                        act("flagPost", {
                          role: person.role,
                          id: person.id,
                          value,
                        });
                    }}
                  >
                    Мэдээлэх
                  </button>
                  <button
                    onClick={() =>
                      confirm("Блоклох уу?") &&
                      act("hideUser", { role: person.role, id: person.id })
                    }
                  >
                    Блоклох
                  </button>
                  <button onClick={() => show("")}>
                    <ChevronLeft size={16} />
                    Буцах
                  </button>
                </div>
              </>
            ))}
        </Sheet>
      )}
    </>
  );
}
