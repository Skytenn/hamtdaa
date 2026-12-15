import { getApps, initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  type Transaction,
  type DocumentData,
} from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { distance, listing, type Post } from "./geo";
import { randomInt, randomUUID } from "node:crypto";
import {
  minute,
  arrival,
  match,
  route,
  type Path,
  type Route,
  nearest,
} from "./match";
import { decode } from "@googlemaps/polyline-codec";
export const app =
  getApps()[0] ??
  initializeApp({
    projectId:
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
  });
export const bucket = () => getStorage(app).bucket();
export const db = getFirestore(app);
export const users = db.collection("users"),
  drivers = db.collection("drivers"),
  rides = db.collection("rides"),
  requests = db.collection("requests"),
  chats = db.collection("conversations");
export class Denied extends Error {}
export function check(
  test: unknown,
  msg = "Үйлдэл хийх боломжгүй. Төлөв болон эрхээ шалгана уу.",
): asserts test {
  if (!test) throw new Denied(msg);
}
export function deadline(r: DocumentData) {
  return Math.max(r.expires, ...Object.values<number>(r.deadlines ?? {}));
}
export function listed(r: DocumentData) {
  return r.state === "open" && r.expires > Date.now();
}
export async function releaseExpired(id: string) {
  const rr = rides.doc(id);
  await db.runTransaction(async (t) => {
    const r = (await t.get(rr)).data();
    if (!r || r.state !== "open") return;
    const deadlines = { ...r.deadlines };
    const expired = r.accepted.filter(
      (k: string) => deadlines[k] <= Date.now(),
    );
    if (!expired.length) return;
    for (const k of expired) {
      delete deadlines[k];
      t.update(requests.doc(k), { state: "expired" });
      t.update(chats.doc(k), { open: false });
    }
    t.update(rr, {
      deadlines,
      accepted: r.accepted.filter((k: string) => !expired.includes(k)),
      seats: r.seats + expired.length,
    });
  });
}
export async function plan(
  r: DocumentData,
  p: Path,
  until: number,
  compute = route,
) {
  const extra = await match(r as Route, p, compute);
  if (!extra) return null;
  let pickupSeconds = extra.pickupSeconds;
  let latest = until - pickupSeconds * 1000;
  if (r.accepted.length) {
    const docs = await db.getAll(
      ...r.accepted.map((id: string) => requests.doc(id)),
    );
    const line = decode(r.line);
    const stops = [{ ...p, waitUntil: until }, ...docs.map((d) => d.data()!)]
      .flatMap((v, index) =>
        [("meeting" in v && v.meeting) || v.from, v.to].map((point, i) => ({
          point,
          index,
          pickup: i === 0,
          deadline: v.waitUntil ?? v.expires,
          order: nearest(point, line).index,
        })),
      )
      .sort((a, b) => a.order - b.order);
    const full = await compute(
      r as Route,
      stops.map((x) => x.point),
    );
    if (full.meters > r.meters + 1000 || full.seconds > r.seconds + 300)
      return null;
    let seconds = 0;
    latest = Infinity;
    for (const [i, stop] of stops.entries()) {
      seconds += full.legs[i];
      if (!stop.pickup) continue;
      if (stop.index === 0) pickupSeconds = seconds;
      latest = Math.min(latest, stop.deadline - seconds * 1000);
    }
  }
  const departAt = r.departAt ?? r.at;
  if (!listed(r) || Math.max(Date.now(), departAt) > latest) return null;
  return {
    ...extra,
    pickupSeconds,
    departAt,
    meetingAt: arrival(departAt, pickupSeconds),
    latest,
  };
}
export function active(d?: DocumentData) {
  return (
    d &&
    (d.state === "started" ||
      (deadline(d) > Date.now() &&
        ["open", "pending", "accepted"].includes(d.state)))
  );
}
export function allowed(
  a: DocumentData | undefined,
  b: DocumentData | undefined,
  x: string,
  y: string,
) {
  return (
    x !== y &&
    a &&
    !a.disabled &&
    b &&
    !b.disabled &&
    !a.blocked.includes(y) &&
    !b.blocked.includes(x)
  );
}
export async function available(t: Transaction, uid: string) {
  const u = (await t.get(users.doc(uid))).data();
  check(u && !u.disabled);
  if (u.current)
    check(
      !active((await t.get(db.doc(u.current))).data()),
      "Идэвхтэй зорчилт байна.",
    );
  return u;
}
async function pair(t: Transaction, d: string, p: string) {
  const [a, b, c] = await t.getAll(users.doc(d), users.doc(p), drivers.doc(d));
  check(allowed(a.data(), b.data(), d, p) && c.get("verified") === true);
}
export async function createRide(
  uid: string,
  path: Path,
  seats: number,
  compute = route,
  delay = 0,
  post?: Post,
) {
  const car = (await drivers.doc(uid).get()).data();
  check(car?.verified && seats < car.capacity);
  const data = await compute(path);
  const ref = rides.doc();
  await db.runTransaction(async (t) => {
    await available(t, uid);
    const car = (await t.get(drivers.doc(uid))).data();
    check(car?.verified && seats < car.capacity);
    const at = Date.now(),
      departAt = at + delay * minute;
    t.create(ref, {
      ...data,
      ...listing(path, post),
      driver: uid,
      seats,
      state: "open",
      at,
      departAt,
      deadlines: {},
      expires: post ? at + post.duration * minute : departAt + 10 * minute,
      accepted: [],
    });
    t.update(users.doc(uid), { current: ref.path, seats });
  });
  return ref.id;
}
export async function requestRide(
  uid: string,
  path: Path,
  id: string,
  compute = route,
  wait = 15,
  post?: Post,
) {
  const ref = requests.doc();
  const at = Date.now(),
    waitUntil = at + wait * minute;
  const ride = id ? (await rides.doc(id).get()).data() : null;
  if (id) check(ride && listed(ride) && ride.seats > 0);
  const extra = ride ? await plan(ride, path, waitUntil, compute) : null;
  check(!ride || extra, "Таны хүлээх хугацаанд амжихгүй байна.");
  await db.runTransaction(async (t) => {
    await available(t, uid);
    if (id) {
      const r = (await t.get(rides.doc(id))).data();
      check(
        r &&
          listed(r) &&
          r.seats > 0 &&
          extra &&
          Date.now() <= extra.latest &&
          JSON.stringify(r.accepted) === JSON.stringify(ride?.accepted),
      );
      await pair(t, r.driver, uid);
      const pending = await t.get(
        requests
          .where("ride", "==", id)
          .where("state", "==", "pending")
          .limit(30),
      );
      check(pending.size < 30, "Хүсэлтийн тоо дүүрсэн.");
    }
    t.create(ref, {
      ...path,
      ...listing(path, post),
      ...extra,
      passenger: uid,
      driver: ride?.driver || "",
      ride: id,
      state: id ? "pending" : "open",
      at,
      waitUntil,
      expires: id
        ? Math.min(ride!.expires, at + 2 * minute, waitUntil)
        : waitUntil,
    });
    t.update(users.doc(uid), { current: ref.path });
  });
  return ref.id;
}
export async function connect(
  uid: string,
  target: string,
  asDriver: boolean,
  path: Path | undefined,
  wait: number,
  compute = route,
) {
  const me = (await users.doc(uid).get()).data();
  check(me && !me.disabled && me.phone, "Утсаар нэвтэрнэ үү.");
  const current = me.current ? await db.doc(me.current).get() : null;
  const live = current && active(current.data()) ? current : null;
  check(
    !live ||
      (live.get("state") === "open" &&
        live.ref.parent.id === (asDriver ? "rides" : "requests")),
    "Өөр идэвхтэй зорчилт байна.",
  );
  const ref = asDriver ? requests.doc(target) : (live?.ref ?? requests.doc());
  const rr = asDriver ? (live?.ref ?? rides.doc()) : rides.doc(target);
  const [q, s] = await db.getAll(ref, rr);
  const source = asDriver ? q : s;
  const owner = source.get(asDriver ? "passenger" : "driver");
  check(
    source.exists &&
      source.get("share") === true &&
      listed(source.data()!) &&
      owner !== uid,
    "Нийтлэл хаагдсан байна.",
  );
  const driver = asDriver ? uid : owner,
    passenger = asDriver ? owner : uid;
  const targetProfile = (await users.doc(owner).get()).data();
  check(allowed(me, targetProfile, uid, owner));
  const car = (await drivers.doc(driver).get()).data();
  check(car?.verified, "Баталгаажсан жолооч шаардлагатай.");
  const at = Date.now();
  check(path || live);
  const r: DocumentData = s.data() ?? {
    ...(await compute(path!)),
    driver,
    at,
    departAt: at,
    state: "open",
    expires: at + wait * minute,
    seats: 1,
    accepted: [],
    deadlines: {},
    share: false,
  };
  const p: DocumentData = q.data() ?? {
    ...path,
    passenger,
    at,
    waitUntil: at + wait * minute,
    expires: at + wait * minute,
    share: false,
    state: "open",
  };
  check(r.seats > 0 && listed(r) && listed(p));
  const extra = await plan(r, p as Path, p.waitUntil ?? p.expires, compute);
  check(extra, "Маршрут эсвэл хүлээх хугацаа тохирохгүй байна.");
  await db.runTransaction(async (t) => {
    const [a, b, u] = await t.getAll(ref, rr, users.doc(uid));
    check(
      ((!a.exists && !q.exists) || a.updateTime?.isEqual(q.updateTime!)) &&
        ((!b.exists && !s.exists) || b.updateTime?.isEqual(s.updateTime!)) &&
        u.get("current") === me.current,
    );
    if (!live) await available(t, uid);
    await pair(t, driver, passenger);
    const lock = users.doc(uid).collection("contacts").doc(owner);
    check(
      ((await t.get(lock)).get("until") ?? 0) <= Date.now(),
      "Дахин хүсэлт илгээхийн өмнө түр хүлээнэ үү.",
    );
    const pending = await t.get(
      requests
        .where("ride", "==", rr.id)
        .where("state", "==", "pending")
        .limit(30),
    );
    check(
      pending.size < 30 && Date.now() <= extra.latest && listed(r) && listed(p),
    );
    t.set(lock, { until: Date.now() + 2 * minute });
    if (!s.exists) t.create(rr, r);
    t.set(ref, {
      ...p,
      ...extra,
      ride: rr.id,
      driver,
      passenger,
      state: "pending",
      invited: asDriver,
      expires: Math.min(p.expires, r.expires, Date.now() + 2 * minute),
    });
    t.update(u.ref, { current: asDriver ? rr.path : ref.path });
  });
}
export async function accept(
  uid: string,
  id: string,
  rid: string,
  compute = route,
) {
  const ref = requests.doc(id),
    rr = rides.doc(rid);
  const [q, s] = await db.getAll(ref, rr);
  const p = q.data(),
    r = s.data();
  check(
    p &&
      r &&
      (p.invited ? p.passenger === uid : r.driver === uid) &&
      listed(r) &&
      r.seats > 0 &&
      active(p) &&
      p.state === "pending" &&
      p.ride === rid &&
      p.driver === r.driver,
  );
  const extra = await plan(r, p as Path, p.waitUntil ?? p.expires, compute);
  check(extra);
  await db.runTransaction(async (t) => {
    const [a, b] = await t.getAll(ref, rr);
    check(
      a.updateTime?.isEqual(q.updateTime!) &&
        b.updateTime?.isEqual(s.updateTime!) &&
        active(a.data()) &&
        active(b.data()),
      "Төлөв өөрчлөгдсөн байна.",
    );
    await pair(t, r.driver, p.passenger);
    check(
      listed(r) && Date.now() <= extra.latest && active(p),
      "Хүлээх хугацаа дууссан.",
    );
    const meetingAt = arrival(extra.departAt, extra.pickupSeconds),
      expires = meetingAt + 10 * minute;
    t.update(rr, {
      seats: r.seats - 1,
      accepted: [...r.accepted, id],
      deadlines: { ...r.deadlines, [id]: expires },
    });
    t.update(ref, {
      ...extra,
      driver: r.driver,
      ride: rid,
      state: "accepted",
      meetingAt,
      expires,
      pin: String(randomInt(100000, 1000000)),
    });
    t.create(chats.doc(id), {
      members: [r.driver, p.passenger],
      open: true,
      expires,
    });
  });
}
export async function transition(
  uid: string,
  id: string,
  action: string,
  value: string,
  meeting?: Path["from"],
) {
  await db.runTransaction(async (t) => {
    const ref = requests.doc(id),
      p = (await t.get(ref)).data();
    check(p && (p.driver === uid || p.passenger === uid));
    const driver = p.driver === uid;
    if (action === "report" || action === "block") {
      const target = driver ? p.passenger : p.driver;
      check(target);
      if (action === "report") {
        check(value.trim());
        t.create(db.collection("reports").doc(), {
          uid,
          target,
          id,
          value,
          at: Date.now(),
        });
      } else {
        const u = (await t.get(users.doc(uid))).data()!;
        t.update(users.doc(uid), {
          blocked: [...new Set([...u.blocked, target])],
        });
      }
      return;
    }
    check(active(p));
    if (action === "meeting" || action === "confirmMeeting") {
      check(p.state === "accepted" && !p.boarded);
      await pair(t, p.driver, p.passenger);
      if (action === "meeting") {
        check(
          meeting && distance(meeting, p.from) <= 500,
          "Эхлэх цэгээс 500 м дотор сонгоно уу.",
        );
        t.update(ref, {
          proposal: { point: meeting, by: uid, key: randomUUID() },
        });
      } else {
        check(p.proposal && p.proposal.by !== uid && p.proposal.key === value);
        t.update(ref, { meeting: p.proposal.point, proposal: null });
      }
      return;
    }
    if (action === "message" || action === "pin") {
      check(["accepted", "started"].includes(p.state));
      await pair(t, p.driver, p.passenger);
      if (action === "message") {
        check(value.trim());
        t.create(chats.doc(id).collection("messages").doc(), {
          uid,
          text: value,
          at: Date.now(),
        });
      } else {
        check(
          driver && p.state === "accepted" && value === p.pin,
          "PIN тохирохгүй байна.",
        );
        t.update(ref, { boarded: true });
      }
      return;
    }
    check(action === "cancel" && p.state !== "started");
    if (p.state === "accepted") {
      const rr = rides.doc(p.ride),
        r = (await t.get(rr)).data();
      check(r?.state === "open" && r.accepted.includes(id));
      t.update(rr, {
        deadlines: Object.fromEntries(
          Object.entries(r.deadlines ?? {}).filter(([key]) => key !== id),
        ),
        seats: r.seats + 1,
        accepted: r.accepted.filter((x: string) => x !== id),
      });
      t.update(chats.doc(id), { open: false });
    }
    t.update(ref, { state: driver ? "rejected" : "cancelled" });
  });
}
export async function changeRide(uid: string, id: string, action: string) {
  await db.runTransaction(async (t) => {
    const ref = rides.doc(id),
      r = (await t.get(ref)).data();
    check(r && r.driver === uid && active(r));
    const all = await t.get(requests.where("ride", "==", id));
    const state =
      action === "start" ? "started" : action === "end" ? "ended" : "cancelled";
    check(state === "ended" ? r.state === "started" : r.state === "open");
    if (state === "started") {
      check(
        r.accepted.length &&
          all.docs.filter(
            (x) =>
              x.get("state") === "accepted" &&
              active(x.data()) &&
              x.get("boarded"),
          ).length === r.accepted.length,
        "Зорчигч бүрийн PIN кодыг шалгана уу.",
      );
      for (const x of all.docs)
        if (x.get("state") === "accepted")
          await pair(t, uid, x.get("passenger"));
    }
    for (const x of all.docs) {
      if (x.get("state") === "pending") t.update(x.ref, { state: "cancelled" });
      if (["accepted", "started"].includes(x.get("state"))) {
        t.update(x.ref, { state });
        t.update(chats.doc(x.id), {
          open: state === "started",
          expires: Date.now() + 86400000,
        });
      }
    }
    t.update(ref, { state });
  });
}
