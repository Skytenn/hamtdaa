import { stream, managePost } from "../backend/discovery";
import { cells, geohash, rough } from "../backend/geo";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encode } from "@googlemaps/polyline-codec";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { match, type Route } from "../backend/match";
import {
  createRide,
  plan,
  releaseExpired,
  active,
  requestRide,
  accept,
  connect,
  users,
  drivers,
  rides,
  requests,
  transition,
  changeRide,
  db,
} from "../backend/db";
import { service, adminOnly } from "../backend/service";
const from = { lat: 47.9, lng: 106.9, label: "A" },
  to = { lat: 47.9, lng: 106.95, label: "B" };
const r: Route = {
  from,
  to,
  line: encode([
    [47.9, 106.9],
    [47.9, 106.95],
  ]),
  legs: [120, 360, 120],
  meters: 4000,
  seconds: 600,
};
const compute = async () => r;
test("pickup ETA includes departure delay and rejects late drivers", async () => {
  const now = Date.now();
  const ride = {
    ...r,
    state: "open",
    at: now,
    departAt: now + 5 * 60000,
    expires: now + 15 * 60000,
    accepted: [],
  };
  const hit = await plan(ride, r, now + 7 * 60000, compute);
  assert.equal(hit?.meetingAt, now + 7 * 60000);
  assert.equal(await plan(ride, r, now + 7 * 60000 - 1, compute), null);
  assert.equal(
    await plan({ ...ride, expires: now - 1 }, r, now + 30 * 60000, compute),
    null,
  );
  await assert.rejects(
    service({ action: "search", path: r, wait: 6 }, "", "", false),
  );
});
test("direction, distance, time", async () => {
  assert.ok(await match(r, r, compute));
  assert.equal(await match(r, { from: to, to: from }, compute), null);
  assert.equal(
    await match(r, { from: { ...from, lat: 47.91 }, to }, compute),
    null,
  );
  for (const delta of [{ seconds: 901 }, { meters: 5001 }])
    assert.equal(await match(r, r, async () => ({ ...r, ...delta })), null);
});
test("admin and anonymous guards", async () => {
  assert.throws(() => adminOnly(false));
  adminOnly(true);
  await assert.rejects(service({ action: "me" }, "", "", false));
});
test("Firestore access, verification, concurrent reservations, PIN, chat, completion", async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST,
    projectId = process.env.GCLOUD_PROJECT;
  assert.equal(host, "127.0.0.1:8189");
  assert.equal(projectId, "demo-hamtdaa");
  const env = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: "127.0.0.1",
      port: 8189,
      rules: readFileSync("backend/firestore.rules", "utf8"),
    },
  });
  try {
    await env.clearFirestore();
    const guestCall = (action: string, data: object = {}) =>
      service({ action, ...data }, "guest1", "", false, undefined, true);
    await assert.rejects(guestCall("request", { path: r }));
    await guestCall("request", { path: r, consent: true });
    const profile = (await guestCall("me")) as {
      guest: boolean;
      rows: { id: string; state: string }[];
    };
    assert.ok(profile.guest);
    assert.equal(profile.rows[0].state, "open");
    await assert.rejects(guestCall("request", { path: r }));
    for (const action of ["admin", "publish", "car", "verify", "accept", "pin"])
      await assert.rejects(guestCall(action, { path: r }));
    await guestCall("cancel", { id: profile.rows[0].id });
    assert.equal(
      (await requests.doc(profile.rows[0].id).get()).get("state"),
      "cancelled",
    );
    for (const uid of ["d", "p", "q", "x"])
      await service(
        { action: "join", value: "name" + uid, consent: true },
        uid,
        "+97600000000",
        false,
      );
    const guest = env.unauthenticatedContext().firestore(),
      stranger = env.authenticatedContext("x").firestore();
    await assertFails(guest.collection("users").get());
    await assertFails(stranger.doc("users/d").get());
    await assertFails(stranger.doc("users/x").update({ admin: true }));
    await assertFails(stranger.doc("rides/fake").set({ driver: "d" }));
    await drivers.doc("d").set({ verified: false, capacity: 2 });
    await assert.rejects(createRide("d", r, 1, compute));
    await assert.rejects(
      service({ action: "verify", id: "d" }, "x", "123", false),
    );
    await service({ action: "verify", id: "d" }, "x", "123", true);
    const ride = await createRide("d", r, 1, compute);
    const ids = await Promise.all(
      ["p", "q"].map((x) => requestRide(x, r, ride, compute)),
    );
    await assert.rejects(requestRide("p", r, ride, compute));
    await assert.rejects(accept("x", ids[0], ride, compute));
    await assert.rejects(transition("p", ids[0], "message", "early"));
    const attempts = await Promise.allSettled(
      ids.map((x) => accept("d", x, ride, compute)),
    );
    assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
    const row = await rides.doc(ride).get();
    assert.equal(row.get("seats"), 0);
    const id = row.get("accepted")[0],
      req = await requests.doc(id).get(),
      p = req.get("passenger");
    await assert.rejects(changeRide("d", ride, "start"));
    await assert.rejects(transition("d", id, "pin", "000000"));
    await transition(p, id, "message", "hello");
    await transition(p, id, "meeting", "", r.from);
    const proposal = (await requests.doc(id).get()).get("proposal");
    await assert.rejects(transition(p, id, "confirmMeeting", proposal.key));
    await transition("d", id, "confirmMeeting", proposal.key);
    assert.deepEqual((await requests.doc(id).get()).get("meeting"), r.from);
    const messages = "conversations/" + id + "/messages";
    const client = env.authenticatedContext(p).firestore();
    await assertSucceeds(
      client.collection(messages).orderBy("at").limitToLast(50).get(),
    );
    await assertFails(stranger.collection(messages).get());
    await assertFails(client.collection(messages).add({ text: "fake" }));
    await transition("d", id, "pin", req.get("pin"));
    await changeRide("d", ride, "start");
    await assert.rejects(transition(p, id, "cancel", ""));
    await changeRide("d", ride, "end");
    await assertFails(client.collection(messages).get());
    assert.equal((await requests.doc(id).get()).get("state"), "ended");
    const next = await createRide("d", r, 1, compute);
    const expired = await requestRide("p", r, next, compute);
    await requests.doc(expired).update({ expires: 0 });
    await assert.rejects(accept("d", expired, next, compute));
    const fresh = await requestRide("q", r, "", compute, 15, {
      share: true,
      message: "Надтай хамт явах уу?",
      duration: 15,
    });
    await assert.rejects(accept("d", fresh, next, compute));
    const reader = stream(from, "d", new AbortController().signal)
      .body!.pipeThrough(new TextDecoderStream())
      .getReader();
    const read = async () => JSON.parse((await reader.read()).value!).items;
    const item = (await read())[0];
    assert.equal(item.id, fresh);
    assert.deepEqual(item.location, rough(from));
    assert.ok(cells(from).includes(geohash(item.location).slice(0, 5)));
    for (const field of ["phone", "passenger", "userId", "from", "to"])
      assert.ok(!(field in item));
    await managePost("q", "passenger", fresh, "edit", "", {
      share: true,
      message: "Зассан",
      duration: 15,
    });
    assert.equal((await read())[0].message, "Зассан");
    await assert.rejects(connect("q", fresh, true, undefined, 15, compute));
    await connect("d", fresh, true, undefined, 15, compute);
    await assert.rejects(accept("d", fresh, next, compute));
    assert.deepEqual(await read(), []);
    await reader.cancel();
    await assert.rejects(connect("d", fresh, true, undefined, 15, compute));
    await accept("q", fresh, next, compute);
    await transition("q", fresh, "cancel", "");
    assert.equal((await rides.doc(next).get()).get("seats"), 1);
    await changeRide("d", next, "stop");
    const later = await createRide("d", r, 1, compute, 10);
    const scheduled = (await rides.doc(later).get()).data()!;
    assert.equal(scheduled.departAt - scheduled.at, 600000);
    assert.equal(scheduled.expires - scheduled.departAt, 600000);
    await assert.rejects(requestRide("p", r, later, compute, 5));
    const direct = await requestRide("p", r, later, compute, 15);
    const sent = (await requests.doc(direct).get()).data()!;
    assert.equal(sent.expires - sent.at, 120000);
    assert.equal(sent.waitUntil - sent.at, 900000);
    await accept("d", direct, later, compute);
    const confirmed = (await requests.doc(direct).get()).data()!;
    assert.equal(confirmed.expires - confirmed.meetingAt, 600000);
    await rides.doc(later).update({ expires: 0 });
    assert.ok(active((await rides.doc(later).get()).data()));
    await rides.doc(later).update({ deadlines: { [direct]: 1 } });
    await requests.doc(direct).update({ expires: 1 });
    await releaseExpired(later);
    assert.equal((await rides.doc(later).get()).get("seats"), 1);
    assert.equal((await requests.doc(direct).get()).get("state"), "expired");
    const published = await requestRide("p", r, "", compute, 30);
    const pub = (await requests.doc(published).get()).data()!;
    assert.equal(pub.expires - pub.at, 1800000);
    const replacement = await createRide("d", r, 1, compute, 0, {
      share: true,
      message: "Туршилт",
      duration: 15,
    });
    await assert.rejects(
      guestCall("connect", { role: "driver", id: replacement, path: r }),
    );
    await connect("x", replacement, false, r, 15, compute);
    const incoming = (await users.doc("x").get()).get("current").split("/")[1];
    await assert.rejects(accept("x", incoming, replacement, compute));
    await accept("d", incoming, replacement, compute);
    await transition("x", incoming, "cancel", "");
    await assert.rejects(connect("x", replacement, false, r, 15, compute));
    await users.doc("q").update({ blocked: ["d"] });
    await assert.rejects(requestRide("q", r, replacement, compute));
    await assert.rejects(connect("q", replacement, false, r, 15, compute));
    await rides.doc(replacement).update({ expires: 0 });
    await assert.rejects(connect("x", replacement, false, r, 15, compute));
  } finally {
    await env.cleanup();
    await db.terminate();
  }
});
