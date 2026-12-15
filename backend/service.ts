import {
  app,
  db,
  users,
  drivers,
  rides,
  requests,
  active,
  plan,
  listed,
  releaseExpired,
  deadline,
  allowed,
  check,
  bucket,
  available,
  createRide,
  connect,
  requestRide,
  accept,
  transition,
  changeRide,
} from "./db";
import {
  minute,
  departureOptions,
  waitOptions,
  point,
  type Path,
} from "./match";
import { decode } from "@googlemaps/polyline-codec";
import { nearest, route, type Point } from "./match";
import { managePost, publicText } from "./discovery";
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
const path = z.object({ from: point, to: point });
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const input = z.object({
  action: z.enum([
    "me",
    "search",
    "route",
    "join",
    "car",
    "publish",
    "request",
    "accept",
    "cancel",
    "start",
    "end",
    "stop",
    "pin",
    "meeting",
    "confirmMeeting",
    "message",
    "block",
    "report",
    "admin",
    "verify",
    "restrict",
    "docs",
    "delete",
    "find",
    "connect",
    "edit",
    "hideUser",
    "flagPost",
    "nearby",
  ]),
  post: z
    .object({
      message: z
        .string()
        .trim()
        .min(2)
        .max(140)
        .refine((m) => !/(?:\d[\s.-]*){8}|\d{2,3}\.\d{4}/.test(m)),
      share: z.literal(true),
      duration: z.literal(waitOptions),
    })
    .optional(),
  role: z.enum(["driver", "passenger"]).optional(),
  id: key.optional(),
  rid: key.optional(),
  value: z.string().trim().max(500).default(""),
  path: path.optional(),
  meeting: point.optional(),
  via: z.array(point).max(16).default([]),
  delay: z.literal(departureOptions).default(0),
  wait: z.literal(waitOptions).default(15),
  seats: z.number().int().min(1).max(8).optional(),
  consent: z.literal(true).optional(),
});
type Doc = FirebaseFirestore.DocumentData;
const list = async (q: FirebaseFirestore.Query) =>
  (await q.get()).docs.map((x) => ({ ...x.data(), id: x.id }) as Doc);
const name = (u?: Doc) => u?.name || "Устсан хэрэглэгч";
const carInfo = (c?: Doc) =>
  c ? [c.brand, c.model, c.color, c.plate].join(" · ") : "";
export function adminOnly(admin: boolean) {
  check(admin === true, "Админы эрх шаардлагатай.");
}
async function other(uid: string, u: Doc | undefined, id: string) {
  const v = (await users.doc(id).get()).data();
  return v && !v.disabled && (!u || allowed(u, v, uid, id)) ? v : null;
}
async function search(
  uid: string,
  u: Doc | undefined,
  p: Path,
  wait: number,
  r?: Doc,
  untilLimit = Infinity,
) {
  const found = await list(
    (r ? requests : rides)
      .where("state", "==", "open")
      .where("expires", ">", Date.now())
      .orderBy("expires")
      .limit(50),
  );
  const results: Doc[] = [];
  for (const x of found) {
    if (results.length === 6) break;
    const driver = r || x;
    if (
      !x.share ||
      !driver.seats ||
      !(await drivers.doc(driver.driver).get()).get("verified")
    )
      continue;
    const v = await other(uid, u, r ? x.passenger : x.driver);
    if (!v) continue;
    const until = r
      ? (x.waitUntil ?? x.expires)
      : Math.min(untilLimit, Date.now() + wait * minute);
    if (driver.departAt > until) continue;
    const extra = await plan(driver, (r ? x : p) as Path, until);
    if (extra)
      results.push({
        id: x.id,
        ...extra,
        area: approximate(x),
        expires: Math.min(
          driver.expires,
          x.expires,
          r ? extra.latest : Infinity,
        ),
        seats: x.seats,
        name: r ? publicText(name(v)) : "Баталгаажсан жолооч",
        ...(r
          ? { from: "Ойролцоох бүс", to: publicText(x.destinationName) }
          : {}),
      });
  }
  return results
    .filter((x) => x.expires > Date.now())
    .sort((a, b) => a.meetingAt - b.meetingAt);
}
export async function service(
  raw: unknown,
  uid: string,
  phone: string,
  admin: boolean,
  form?: FormData,
  guest = false,
) {
  const b = input.parse(raw),
    { action: a, value } = b;
  const user = uid ? users.doc(uid) : null,
    u = (await user?.get())?.data();
  check(!u?.disabled || (u?.deleting && a === "delete"), "Эрх хязгаарлагдсан.");
  if (a === "route") {
    const endpoints = path.parse(b.path);
    check(!b.via.length || !!(uid && phone && !guest));
    const { line, meters, seconds, traffic, staticSeconds } = await route(
      endpoints,
      b.via,
      true,
    );
    return { line, meters, seconds, traffic, staticSeconds };
  }
  if (a === "nearby") {
    check(uid && u);
    const req = (await requests.doc(key.parse(b.id)).get()).data();
    check(req && req.passenger === uid && listed(req));
    return search(
      uid,
      u,
      req as Path,
      30,
      undefined,
      req.waitUntil ?? req.expires,
    );
  }
  if (a === "search") return search(uid, u, path.parse(b.path), b.wait);
  check(uid && user && (guest || phone));
  if (a === "request" && b.id) {
    check(!guest && phone);
    await connect(uid, b.id, false, path.parse(b.path), b.wait);
    return {};
  }
  if (a === "connect") {
    check(!guest && phone && b.role);
    await connect(uid, key.parse(b.id), b.role === "passenger", b.path, b.wait);
    return {};
  }
  if (["edit", "hideUser", "flagPost"].includes(a)) {
    check(b.role && u);
    await managePost(uid, b.role, key.parse(b.id), a, value, b.post, b.seats);
    return {};
  }
  if (guest) {
    check(
      [
        "me",
        "request",
        "cancel",
        "accept",
        "meeting",
        "confirmMeeting",
        "message",
        "report",
        "block",
        "delete",
      ].includes(a),
      "Жолоочоор ашиглахын тулд утсаар нэвтэрнэ үү.",
    );
    check(!u || u.guest === true);
    if (!u && a === "me") return { guest: true, rows: [] };
    if (!u) {
      check(a === "request" && b.consent, "Нас болон нөхцөлөө батална уу.");
      path.parse(b.path);
      await user.create({
        guest: true,
        name: "Зочин " + randomUUID().slice(0, 5).toUpperCase(),
        blocked: [],
        disabled: false,
        consentAt: Date.now(),
      });
      await requestRide(
        uid,
        path.parse(b.path),
        b.id || "",
        undefined,
        b.post?.duration ?? b.wait,
        b.post,
      );
      return {};
    }
  } else if (u?.guest && a === "me") return { join: true };
  else check(!u?.guest || a === "join");
  if (a === "join") {
    check(b.consent && (!u || u.guest));
    if (u?.guest) {
      await user.update({
        guest: false,
        phone,
        name: z.string().min(2).max(40).parse(value),
        consentAt: Date.now(),
      });
      return {};
    }
    await user.create({
      name: z.string().min(2).max(40).parse(value),
      phone,
      blocked: [],
      disabled: false,
      consentAt: Date.now(),
    });
    return {};
  }
  if (a === "me" && !u) return { join: true };
  check(u);
  const driver = drivers.doc(uid),
    car = (await driver.get()).data();
  if (a === "me") {
    if (u.current?.startsWith("rides/")) {
      const current = await db.doc(u.current).get();
      if (
        current.get("state") === "open" &&
        Object.values<number>(current.get("deadlines") ?? {}).some(
          (x) => x <= Date.now(),
        )
      )
        await releaseExpired(current.id);
    }
    const history = [
      ...(await list(
        rides.where("driver", "==", uid).orderBy("at", "desc").limit(30),
      )),
      ...(await list(
        requests.where("passenger", "==", uid).orderBy("at", "desc").limit(30),
      )),
    ].sort((a, b) => b.at - a.at);
    const rows: Doc[] = [];
    for (const x of history.slice(0, 30)) {
      const state = active(x)
        ? x.state
        : ["open", "accepted", "pending"].includes(x.state)
          ? "expired"
          : x.state;
      const asDriver = !x.passenger;
      const people: Doc[] = [];
      const via: Point[] = [];
      const group = asDriver
        ? await list(requests.where("ride", "==", x.id))
        : [x];
      for (const p of group) {
        if (
          !p.driver ||
          (asDriver &&
            ["pending", "accepted"].includes(p.state) &&
            !active(p)) ||
          (asDriver &&
            !["accepted", "pending", "started", "ended"].includes(p.state))
        )
          continue;
        const id = asDriver ? p.passenger : p.driver;
        const v = await other(uid, u, id);
        const confirmed =
          ["accepted", "started"].includes(p.state) && active(p);
        if (asDriver && confirmed && v) via.push(p.meeting ?? p.from, p.to);
        const matchPath =
          v && p.state === "pending" && active(p)
            ? asDriver
              ? p
              : (await rides.doc(p.ride).get()).data()
            : undefined;
        people.push({
          ...(matchPath ? { area: approximate(matchPath) } : {}),
          id: p.id,
          invited: p.invited,
          rideId: p.ride,
          name: !v
            ? "Холболт хаалттай"
            : asDriver || confirmed
              ? name(v)
              : "Жолооч",
          state: p.state,
          expires: p.expires,
          meetingAt: p.meetingAt,
          departAt: p.departAt,
          meters: p.meters,
          seconds: p.seconds,
          boarded: p.boarded,
          chat: !!(confirmed && v),
          ...(asDriver
            ? {
                from:
                  confirmed && v
                    ? pickup(p.meeting ?? p.from)
                    : "Ойролцоох бүс",
                to: confirmed && v ? p.to.label : p.destinationName,
              }
            : {}),
          ...(confirmed && v
            ? {
                meeting: p.meeting ?? p.from,
                proposal: p.proposal
                  ? {
                      point: p.proposal.point,
                      key: p.proposal.key,
                      mine: p.proposal.by === uid,
                    }
                  : undefined,
                ...(!asDriver
                  ? {
                      pin: p.pin,
                      car: carInfo((await drivers.doc(id).get()).data()),
                    }
                  : {}),
              }
            : {}),
        });
      }
      if (via.length) {
        const line = decode(x.line);
        via.sort((a, b) => nearest(a, line).index - nearest(b, line).index);
      }
      rows.push({
        ...(active(x)
          ? { mapPath: { from: x.meeting ?? x.from, to: x.to, via } }
          : {}),
        id: x.id,
        post: x.share
          ? { message: x.message, duration: x.duration, share: true }
          : undefined,
        state,
        asDriver,
        people,
        from: x.from.label,
        to: x.to.label,
        at: x.at,
        expires: deadline(x),
        listedUntil: x.expires,
        departAt: x.departAt,
        meetingAt: x.meetingAt,
        waitUntil: x.waitUntil,
        seats: x.seats,
      });
    }
    return {
      name: u.name,
      phone,
      guest,
      admin,
      seats: u.seats,
      car: carInfo(car),
      capacity: car?.capacity,
      verified: car?.verified,
      rows,
    };
  }
  if (a === "find") {
    const r = (await rides.doc(key.parse(b.id)).get()).data();
    check(r && r.driver === uid && listed(r));
    return search(uid, u, r as Path, b.wait, r);
  }
  if (a === "car") {
    check(!car && form);
    const str = z.string().trim().min(2).max(32);
    const data = z
      .object({
        plate: str,
        brand: str,
        model: str,
        color: str,
        capacity: z.coerce.number().int().min(2).max(9),
      })
      .parse(Object.fromEntries(form));
    const folder = "private/" + uid + "/" + randomUUID();
    try {
      for (const field of ["license", "certificate"]) {
        const f = form.get(field);
        check(
          f instanceof File &&
            f.size <= 4_000_000 &&
            ["image/jpeg", "image/png", "image/webp"].includes(f.type),
        );
        const image = sharp(Buffer.from(await f.arrayBuffer()), {
          limitInputPixels: 25000000,
        });
        check(
          ["jpeg", "png", "webp"].includes(
            (await image.metadata()).format || "",
          ),
        );
        await bucket()
          .file(folder + "/" + field)
          .save(
            await image
              .rotate()
              .resize({ width: 1600, withoutEnlargement: true })
              .jpeg()
              .toBuffer(),
            {
              contentType: "image/jpeg",
              metadata: { cacheControl: "private,no-store" },
            },
          );
      }
      await db.runTransaction(async (t) => {
        check((await t.get(user)).get("disabled") === false);
        t.create(driver, { ...data, folder, verified: false });
      });
    } catch (e) {
      await bucket().deleteFiles({ prefix: folder + "/" });
      throw e;
    }
  } else if (a === "publish")
    await createRide(
      uid,
      path.parse(b.path),
      b.seats ?? 1,
      undefined,
      b.post ? 0 : b.delay,
      b.post,
    );
  else if (a === "request")
    await requestRide(
      uid,
      path.parse(b.path),
      b.id || "",
      undefined,
      b.post?.duration ?? b.wait,
      b.post,
    );
  else if (a === "accept") await accept(uid, key.parse(b.id), key.parse(b.rid));
  else if (
    [
      "cancel",
      "meeting",
      "confirmMeeting",
      "message",
      "pin",
      "report",
      "block",
    ].includes(a)
  )
    await transition(uid, key.parse(b.id), a, value, b.meeting);
  else if (["start", "stop", "end"].includes(a))
    await changeRide(uid, key.parse(b.id), a);
  else if (a === "delete") {
    await db.runTransaction(async (t) => {
      if (!(await t.get(user)).get("deleting")) await available(t, uid);
      t.update(user, { disabled: true, deleting: true });
    });
    if (!guest) await bucket().deleteFiles({ prefix: "private/" + uid + "/" });
    await driver.delete();
    await getAuth(app).deleteUser(uid);
    await user.delete();
  } else {
    adminOnly(admin);
    if (a === "admin") {
      const people = await list(users.where("disabled", "in", [true, false]));
      return {
        people: await Promise.all(
          people.map(async (x) => {
            const c = (await drivers.doc(x.id).get()).data();
            return {
              id: x.id,
              name: x.name,
              disabled: x.disabled,
              car: carInfo(c),
              capacity: c?.capacity,
              verified: c?.verified,
            };
          }),
        ),
        rides: (await list(rides.orderBy("at", "desc").limit(100))).map(
          (x) => ({ id: x.id, driver: x.driver, state: x.state }),
        ),
        reports: await list(
          db.collection("reports").orderBy("at", "desc").limit(100),
        ),
      };
    }
    const id = key.parse(b.id);
    if (a === "docs") {
      const c = (await drivers.doc(id).get()).data();
      check(c);
      return Promise.all(
        ["license", "certificate"].map(
          async (field) =>
            "data:image/jpeg;base64," +
            (
              await bucket()
                .file(c.folder + "/" + field)
                .download()
            )[0].toString("base64"),
        ),
      );
    }
    check(id !== uid);
    if (a === "verify") await drivers.doc(id).update({ verified: true });
    if (a === "restrict")
      await users
        .doc(id)
        .update({ disabled: z.enum(["yes", "no"]).parse(value) === "yes" });
  }
  return {};
}

// Fixed grid cells, never raw coordinates, for unconfirmed matches.
function approximate(x: Doc) {
  const cell = (p: Point) => ({
    lat: Math.round(p.lat * 200) / 200,
    lng: Math.round(p.lng * 150) / 150,
  });
  return { from: cell(x.from), to: cell(x.to) };
}
function pickup(p: Path["from"]) {
  return p.label === "Миний байршил"
    ? "Ойролцоогоор " + p.lat.toFixed(2) + ", " + p.lng.toFixed(2)
    : p.label;
}
