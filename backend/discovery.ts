import {
  users,
  rides,
  requests,
  drivers,
  allowed,
  listed,
  check,
  db,
} from "./db";
import { cells, distance, listing, type Post } from "./geo";
import type { Path, Point } from "./match";
import { minute } from "./match";
import { FieldValue, type DocumentData } from "firebase-admin/firestore";
export function publicText(value: string) {
  return value.replace(/(?:\d[\s().+-]*){8,}|\d{2,3}\.\d{4,}/g, "•••");
}
export function publicPost(
  id: string,
  x: DocumentData,
  u: DocumentData,
  center: Point,
) {
  if (
    !listed(x) ||
    !x.share ||
    u.disabled ||
    !x.approximateLocation ||
    (!x.passenger && !x.seats)
  )
    return;
  const meters = distance(center, x.approximateLocation);
  if (meters > 1000) return;
  return {
    id,
    role: x.passenger ? "passenger" : "driver",
    name: publicText(u.name),
    location: x.approximateLocation,
    destination: x.destinationCoordinates,
    label: publicText(x.destinationName),
    message: publicText(x.message),
    at: x.at,
    expires: x.expires,
    seats: x.seats,
    meters: Math.round(meters / 100) * 100,
  };
}
export function stream(center: Point, uid: string, signal: AbortSignal) {
  const encoder = new TextEncoder();
  let stop = () => {};
  const body = new ReadableStream({
    start(controller) {
      const groups = new Map<string, FirebaseFirestore.QuerySnapshot>();
      const listeners: Array<() => void> = [];
      let done = false,
        version = 0;
      const timer = setTimeout(() => stop(), 55000);
      const send = (data: unknown) => {
        if (!done)
          controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
      };
      stop = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        listeners.forEach((fn) => fn());
        signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {}
      };
      const fail = () => {
        send({ error: "Ойр орчмын мэдээлэл авч чадсангүй." });
        stop();
      };
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) {
        stop();
        return;
      }
      async function update() {
        if (groups.size < 2 || done) return;
        const revision = ++version;
        const candidates = [...groups.values()]
          .flatMap((s) => s.docs)
          .filter((d) => {
            const x = d.data();
            return (
              listed(x) &&
              x.share &&
              x.approximateLocation &&
              distance(center, x.approximateLocation) <= 1000
            );
          });
        const ids = [
          ...new Set(
            candidates
              .map((d) => d.get("passenger") || d.get("driver"))
              .concat(uid ? [uid] : []),
          ),
        ];
        const profiles = ids.length
          ? await db.getAll(...ids.map((id) => users.doc(id)))
          : [];
        const people = new Map(profiles.map((x) => [x.id, x.data()]));
        const me = people.get(uid);
        if (me?.disabled) {
          stop();
          return;
        }
        const carIds = candidates
          .filter((x) => !x.get("passenger"))
          .map((x) => x.get("driver"));
        const cars = carIds.length
          ? await db.getAll(...carIds.map((id) => drivers.doc(id)))
          : [];
        const verified = new Set(
          cars.filter((x) => x.get("verified") === true).map((x) => x.id),
        );
        const result = [];
        for (const doc of candidates) {
          const x = doc.data(),
            owner = x.passenger || x.driver,
            u = people.get(owner);
          if (
            !u ||
            owner === uid ||
            (!x.passenger && !verified.has(owner)) ||
            (me && !allowed(me, u, uid, owner))
          )
            continue;
          const post = publicPost(doc.id, x, u, center);
          if (post) result.push(post);
        }
        if (version === revision)
          send({ items: result.sort((a, b) => a.meters - b.meters) });
      }
      for (const col of [rides, requests]) {
        const query = col
          .where("cell", "in", cells(center))
          .where("state", "==", "open")
          .where("expires", ">", Date.now())
          .orderBy("expires")
          .limit(120);
        listeners.push(
          query.onSnapshot((s) => {
            groups.set(col.id, s);
            void update().catch(fail);
          }, fail),
        );
      }
      if (uid)
        listeners.push(
          users.doc(uid).onSnapshot(() => {
            void update().catch(fail);
          }, fail),
        );
    },
    cancel() {
      stop();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
export async function managePost(
  uid: string,
  role: string,
  id: string,
  action: string,
  value: string,
  post?: Post,
  seats?: number,
) {
  const ref = (role === "driver" ? rides : requests).doc(id);
  await db.runTransaction(async (t) => {
    const snap = await t.get(ref),
      x = snap.data();
    check(x && listed(x));
    const owner = x.passenger || x.driver;
    const [a, b] = await t.getAll(users.doc(uid), users.doc(owner));
    if (action === "edit") {
      check(owner === uid && post && post.share);
      const changes: DocumentData = {
        ...listing(x as Path, post),
        expires: Date.now() + post.duration * minute,
      };
      if (x.passenger) changes.waitUntil = changes.expires;
      else {
        const car = (await t.get(drivers.doc(uid))).data();
        check(
          car?.verified &&
            seats !== undefined &&
            seats + x.accepted.length < car.capacity &&
            changes.expires >= x.departAt,
        );
        changes.seats = seats;
      }
      t.update(ref, changes);
      return;
    }
    check(x.share && allowed(a.data(), b.data(), uid, owner));
    if (action === "hideUser")
      t.update(a.ref, { blocked: FieldValue.arrayUnion(owner) });
    else {
      check(value);
      t.create(db.collection("reports").doc(), {
        uid,
        target: owner,
        id,
        value,
        at: Date.now(),
      });
    }
  });
}
