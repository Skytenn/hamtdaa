import { useState, useEffect } from "react";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  limitToLast,
} from "firebase/firestore";
import { api, firebase, errorText, type Person, type Ride } from "./api";
import { Button } from "./Button";
import { MapView, Place } from "./Map";
import { Sheet, type SheetState } from "./Sheet";
import type { Point } from "../backend/match";
import {
  Send,
  ShieldCheck,
  ArrowRight,
  ChevronDown,
  CarFront,
  Footprints,
  Clock3,
  History as HistoryIcon,
  Phone,
  Route,
  MapPin,
  MessageCircle,
} from "lucide-react";
export type Act = (action: string, data?: object) => void;
const labels: Record<string, string> = {
  open: "Нийтэлсэн",
  pending: "Хариу хүлээж байна",
  accepted: "Зөвшөөрсөн",
  started: "Замд гарсан",
  ended: "Дууссан",
  expired: "Хугацаа дууссан",
  cancelled: "Цуцалсан",
  rejected: "Татгалзсан",
};
function time(ms: number) {
  return new Date(ms).toLocaleTimeString("mn", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
export function Extra({ p }: { p: Person }) {
  return (
    <small>
      {p.meetingAt && (
        <>
          <b>Уулзах цаг ≈ {time(p.meetingAt)}</b>
          {p.departAt && " · Гарах " + time(p.departAt)}
          <br />
        </>
      )}
      Нэмэлт {Math.ceil(p.meters)} м · {Math.ceil(p.seconds / 60)} мин
    </small>
  );
}
function Meeting({ p, act }: { p: Person; act: Act }) {
  const [point, set] = useState<Point>();
  const proposal = p.proposal;
  return (
    <>
      {proposal && (
        <div>
          <a
            className="meeting"
            href={
              "https://www.google.com/maps/search/?api=1&query=" +
              proposal.point.lat +
              "," +
              proposal.point.lng
            }
          >
            Санал болгосон цэг · {proposal.point.label} ↗
          </a>
          {proposal.mine ? (
            <small>Хариу хүлээж байна</small>
          ) : (
            <Button
              onClick={() =>
                act("confirmMeeting", { id: p.id, value: proposal.key })
              }
            >
              Энд уулзъя
            </Button>
          )}
        </div>
      )}
      <details>
        <summary>Өөр уулзах цэг санал болгох</summary>
        <div className="places">
          <Place caption="Уулзах цэг" value={point} set={set} />
        </div>
        {point && (
          <Button onClick={() => act("meeting", { id: p.id, meeting: point })}>
            Санал болгох
          </Button>
        )}
      </details>
    </>
  );
}
function Chat({ id, act }: { id: string; act: Act }) {
  const [messages, set] = useState<{ uid: string; text: string; at: number }[]>(
      [],
    ),
    [err, fail] = useState("");
  useEffect(
    () =>
      onSnapshot(
        query(
          collection(firebase().db, "conversations", id, "messages"),
          orderBy("at"),
          limitToLast(50),
        ),
        (s) =>
          set(
            s.docs.map((x) => ({
              uid: x.get("uid"),
              text: x.get("text"),
              at: x.get("at"),
            })),
          ),
        () => fail("Чат хаагдсан."),
      ),
    [id],
  );
  return (
    <details>
      <summary>
        <MessageCircle size={17} />
        Чат
      </summary>
      {err}
      <div className="max-h-56 overflow-auto">
        {messages.map((m, i) => (
          <p
            key={i}
            className={
              m.uid === firebase().auth.currentUser?.uid ? "text-right" : ""
            }
          >
            {m.text}{" "}
            <small>
              {new Date(m.at).toLocaleTimeString("mn", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          </p>
        ))}
      </div>
      {["Очлоо", "5 минутын дараа очно"].map((value) => (
        <Button
          variant="secondary"
          key={value}
          onClick={() => act("message", { id, value })}
        >
          {value}
        </Button>
      ))}
      <form
        className="flex"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          try {
            await api("message", { id, value: new FormData(form).get("text") });
            form.reset();
          } catch (e) {
            fail(errorText(e));
          }
        }}
      >
        <input
          name="text"
          required
          maxLength={500}
          placeholder="Зурвас бичих"
        />
        <Button aria-label="Илгээх">
          <Send size={18} />
        </Button>
      </form>
    </details>
  );
}
type Props = {
  rows: Ride[];
  now: number;
  act: Act;
  current?: Point;
  gps: () => void;
  state: SheetState;
  change: (s: SheetState) => void;
  busy: boolean;
  error: string;
  notice: string;
  home: () => void;
  login?: () => void;
};
function activeRide(r: Ride, now: number) {
  return (
    r.state === "started" ||
    (r.expires > now && ["open", "pending", "accepted"].includes(r.state))
  );
}
function EditPost({ ride, act }: { ride: Ride; act: Act }) {
  const [open, toggle] = useState(false);
  return open ? (
    <form
      className="stack gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        act("edit", {
          id: ride.id,
          role: ride.asDriver ? "driver" : "passenger",
          post: {
            message: data.get("message"),
            duration: Number(data.get("minutes")),
            share: true,
          },
          ...(ride.asDriver ? { seats: Number(data.get("seats")) } : {}),
        });
        toggle(false);
      }}
    >
      <input
        name="message"
        aria-label="Нийтлэлийн текст"
        required
        minLength={2}
        maxLength={140}
        defaultValue={ride.post?.message}
      />
      <label>
        Идэвхтэй хугацаа{" "}
        <select name="minutes" defaultValue={ride.post?.duration}>
          {[5, 10, 15, 30].map((n) => (
            <option key={n} value={n}>
              {n} мин
            </option>
          ))}
        </select>
      </label>
      {ride.asDriver && (
        <label>
          Сул суудал
          <input
            type="number"
            name="seats"
            required
            min={1}
            max={8}
            defaultValue={ride.seats}
          />
        </label>
      )}
      <div className="trip-actions">
        <Button>Хадгалах</Button>
        <Button type="button" variant="secondary" onClick={() => toggle(false)}>
          Буцах
        </Button>
      </div>
    </form>
  ) : (
    <button className="edit-post" onClick={() => toggle(true)}>
      Нийтлэл засах
    </button>
  );
}
function RouteLine({ ride: r }: { ride: Ride }) {
  return (
    <details className="trip-route">
      <summary>
        <span>{r.from.split(",")[0]}</span>
        <ArrowRight size={16} />
        <span>{r.to.split(",")[0]}</span>
        <ChevronDown size={16} />
      </summary>
      <small>
        {r.from} → {r.to}
      </small>
    </details>
  );
}
function History({ rows, act }: { rows: Ride[]; act: Act }) {
  return (
    <div className="trip-history">
      {rows.map((r) => (
        <details key={r.id}>
          <summary>
            <div className="trip-meta">
              <span>
                {new Date(r.at).toLocaleDateString("mn")} · {time(r.at)}
              </span>
              <span>
                {["accepted", "open", "pending"].includes(r.state)
                  ? labels.expired
                  : labels[r.state]}
              </span>
            </div>
            <div className="trip-path">
              {r.asDriver ? <CarFront size={18} /> : <Footprints size={18} />}
              <b>
                {r.from.split(",")[0]} → {r.to.split(",")[0]}
              </b>
              <ChevronDown size={16} />
            </div>
          </summary>
          <div className="trip-detail">
            <span>
              {r.from} → {r.to}
            </span>
            {r.people.map((p) => (
              <div key={p.id}>
                <b>{p.name}</b>
                <Safety p={p} act={act} />
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
function Safety({ p, act }: { p: Person; act: Act }) {
  return (
    <details className="trip-safety">
      <summary>
        <ShieldCheck size={17} /> Аюулгүй байдал
      </summary>
      <div className="trip-actions">
        <Button
          variant="secondary"
          onClick={() => {
            const value = prompt("Гомдлоо бичнэ үү");
            if (value) act("report", { id: p.id, value });
          }}
        >
          Мэдээлэх
        </Button>
        <Button
          variant="destructive"
          onClick={() =>
            confirm("Хэрэглэгчийг блоклох уу?") && act("block", { id: p.id })
          }
        >
          Блоклох
        </Button>
      </div>
    </details>
  );
}
function Participant({
  p,
  r,
  act,
  now,
  number,
}: {
  p: Person;
  r: Ride;
  act: Act;
  now: number;
  number?: number;
}) {
  const driver = r.asDriver && r.state === "open";
  return (
    <div className="trip-person" id={"match-" + p.id}>
      <div className="trip-meta">
        <b>
          {number ? number + ". " : ""}
          {p.name}
        </b>
        {p.pin && r.state === "accepted" && (
          <strong className="trip-pin">PIN · {p.pin}</strong>
        )}
        {(p.invited ? !r.asDriver : driver) && p.state === "pending" && (
          <small>Хариу өгөх {Math.ceil((p.expires - now) / 1000)} сек</small>
        )}
        {driver && p.state === "accepted" && (
          <small>{time(p.expires)} хүртэл</small>
        )}
      </div>
      {p.from && (
        <>
          <span>
            {p.from} → {p.to}
          </span>
          <Extra p={p} />
        </>
      )}
      {p.car && <span>{p.car}</span>}
      {p.meeting && (
        <a
          className="meeting"
          href={
            "https://www.google.com/maps/search/?api=1&query=" +
            p.meeting.lat +
            "," +
            p.meeting.lng
          }
        >
          <MapPin size={16} />
          Уулзах цэг · {p.meeting.label} ↗
        </a>
      )}
      {(p.invited ? !r.asDriver : driver) && p.state === "pending" && (
        <div className="trip-actions">
          <Button
            onClick={() => act("accept", { id: p.id, rid: p.rideId ?? r.id })}
          >
            Зөвшөөрөх
          </Button>
          <Button
            variant="secondary"
            onClick={() => act("cancel", { id: p.id })}
          >
            Татгалзах
          </Button>
        </div>
      )}
      {driver && p.state === "accepted" && (
        <div className="trip-actions">
          {p.boarded ? (
            <b>PIN батлагдсан</b>
          ) : (
            <Button
              onClick={() => {
                const value = prompt("Зорчигчийн PIN");
                if (value) act("pin", { id: p.id, value });
              }}
            >
              PIN шалгах
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => act("cancel", { id: p.id })}
          >
            Суудал цуцлах
          </Button>
        </div>
      )}
      {p.chat && p.state === "accepted" && !p.boarded && (
        <Meeting p={p} act={act} />
      )}
      <div className="trip-tools">
        {p.chat && <Chat id={p.id} act={act} />}
        <Safety p={p} act={act} />
      </div>
    </div>
  );
}
export function Trips({
  rows,
  now,
  act,
  current,
  gps,
  state,
  change,
  busy,
  error,
  notice,
  home,
  login,
}: Props) {
  const ride = rows.find((r) => activeRide(r, now));
  const history = rows.filter((r) => !activeRide(r, now));
  const path = ride?.mapPath;
  const [items, set] = useState<Person[]>([]),
    [err, fail] = useState("");
  const canSearch =
    !!ride &&
    ride.state === "open" &&
    ride.listedUntil > now &&
    (!ride.asDriver || ride.seats > 0);
  const id = ride?.id,
    driver = ride?.asDriver;
  useEffect(() => {
    set([]);
    fail("");
    if (!canSearch || !id) return;
    let live = true;
    const load = () =>
      api<Person[]>(driver ? "find" : "nearby", { id })
        .then((x) => {
          if (live) {
            set(x);
            fail("");
          }
        })
        .catch((e) => {
          if (live) {
            set([]);
            fail(errorText(e));
          }
        });
    void load();
    const timer = setInterval(load, 20000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, driver, canSearch, ride?.seats]);
  const people =
    ride?.people.filter(
      (p) => !["pending", "accepted"].includes(p.state) || p.expires > now,
    ) ?? [];
  const matches = canSearch
    ? items.filter((p) => p.expires > now && !people.some((x) => x.id === p.id))
    : [];
  const pins = [...people, ...matches].filter((p) => p.area);
  const started = ride?.state === "started";
  const origin =
    current && path?.from.lat === current.lat && path.from.lng === current.lng
      ? current
      : path?.from;
  return (
    <>
      <MapView
        {...path}
        from={origin}
        current={current}
        recenter={gps}
        passengers={driver}
        people={pins}
        select={(key) => {
          change("expanded");
          requestAnimationFrame(() =>
            document
              .getElementById("match-" + key)
              ?.scrollIntoView({ block: "center" }),
          );
        }}
      />
      <Sheet enabled state={state} change={change} busy={busy}>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {ride ? (
          <>
            <div className="trip-heading">
              <b>
                {driver ? <CarFront size={19} /> : <Footprints size={19} />}
                {driver ? "Жолооч" : "Зорчигч"}
              </b>
              <span>
                {!driver && ride.state === "pending" && people[0]?.invited
                  ? "Жолоочийн урилга"
                  : labels[ride.state]}
              </span>
            </div>
            <RouteLine ride={ride} />
            {!started && (
              <div className="trip-meta">
                <span>
                  <Clock3 size={15} />
                  {driver
                    ? "Гарах " + time(ride.departAt ?? ride.at)
                    : ride.state === "pending"
                      ? (people[0]?.invited ? "Хариу өгөх " : "Хариу хүлээх ") +
                        Math.ceil((ride.expires - now) / 1000) +
                        " сек"
                      : ride.state === "accepted"
                        ? "Уулзах ≈ " + time(ride.meetingAt ?? ride.at)
                        : "Хүлээх " + time(ride.expires) + " хүртэл"}
                </span>
                {driver ? (
                  <small>{ride.seats} сул суудал</small>
                ) : ride.state === "accepted" ? (
                  <small>{time(ride.expires)} хүртэл</small>
                ) : null}
              </div>
            )}
            {driver && !started && (
              <small>
                {ride.listedUntil > now
                  ? "Зар " + time(ride.listedUntil) + " хүртэл"
                  : "Зар хаагдсан"}
              </small>
            )}
            {canSearch &&
              (err ? (
                <small role="alert">{err}</small>
              ) : !matches.length && !people.length ? (
                <small>{driver ? "Зорчигч" : "Жолооч"} хайж байна…</small>
              ) : null)}
            {people.map((p) => (
              <Participant
                key={p.id}
                p={p}
                r={ride}
                act={act}
                now={now}
                number={pins.indexOf(p) + 1}
              />
            ))}
            {driver && !started && people.some((p) => p.boarded) && (
              <Button onClick={() => act("start", { id: ride.id })}>
                Зорчилт эхлэх
              </Button>
            )}
            {driver && started && (
              <Button onClick={() => act("end", { id: ride.id })}>
                Зорчилт дуусгах
              </Button>
            )}
            {matches.map((p) => (
              <div className="trip-person" key={p.id} id={"match-" + p.id}>
                <b>
                  {pins.indexOf(p) + 1}. {p.name}
                </b>
                {p.from && (
                  <span>
                    {p.from} → {p.to}
                  </span>
                )}
                <Extra p={p} />
                <Button
                  onClick={() =>
                    act("connect", {
                      id: p.id,
                      role: driver ? "passenger" : "driver",
                    })
                  }
                >
                  Холбогдох
                </Button>
              </div>
            ))}
            {!!pins.length && <small>A · Эхлэх бүс &nbsp; B · Очих бүс</small>}
            {ride.post && ride.state === "open" && ride.listedUntil > now && (
              <EditPost ride={ride} act={act} />
            )}
            <div className="trip-actions trip-footer">
              <a href="tel:102" aria-label="Яаралтай тусламж 102">
                <Phone size={17} />
                102
              </a>
              {!started && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    act(driver ? "stop" : "cancel", { id: ride.id })
                  }
                >
                  Цуцлах
                </Button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="trip-heading">
              <b>
                <Route size={21} />
                Зорчилт
              </b>
              {login && <button onClick={login}>Нэвтрэх</button>}
            </div>
            {history.length === 0 ? (
              <div className="trip-empty">
                <b>Идэвхтэй зорчилт алга</b>
                <small>
                  {login
                    ? "Зочиноор чиглэл хайж, хүсэлт илгээх боломжтой."
                    : "Таны хүсэлт, захиалга энд харагдана."}
                </small>
              </div>
            ) : null}
            <Button onClick={home}>
              Чиглэл хайх <ArrowRight size={18} />
            </Button>
          </>
        )}
        {!!history.length && (
          <>
            <h3 className="history-label">
              <HistoryIcon size={17} />
              Түүх · {history.length}
            </h3>
            <History rows={history} act={act} />
          </>
        )}
        {busy && <small>Түр хүлээнэ үү…</small>}
      </Sheet>
    </>
  );
}
