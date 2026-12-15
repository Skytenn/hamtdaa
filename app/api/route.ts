import { getAppCheck } from "firebase-admin/app-check";
import { getAuth } from "firebase-admin/auth";
import { createHash } from "node:crypto";
import { app, db, check, Denied } from "../../backend/db";
import { service } from "../../backend/service";
import { stream } from "../../backend/discovery";
import { point } from "../../backend/match";
import { ZodError } from "zod";
export async function POST(req: Request) {
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
    if (!appId) return reply({ error: "Firebase тохиргоо дутуу байна." }, 503);
    const token = await getAppCheck(app)
      .verifyToken(req.headers.get("X-Firebase-AppCheck") || "")
      .catch(() => null);
    check(token?.appId === appId);
    const auth = req.headers.get("authorization");
    const user = auth
      ? await getAuth(app)
          .verifyIdToken(auth.slice(7), true)
          .catch(() => null)
      : null;
    const guest = user?.firebase.sign_in_provider === "anonymous";
    check(!auth || guest || user?.firebase.sign_in_provider === "phone");
    const size = Number(req.headers.get("content-length") || Infinity);
    check(size <= 8100000);
    const multipart = req.headers
      .get("content-type")
      ?.startsWith("multipart/form-data");
    check(multipart || size <= 5000);
    const form = multipart ? await req.formData() : undefined;
    const raw = form ? { action: "car" } : await req.json();
    const ip =
      req.headers.get("x-forwarded-for")?.split(",").at(-1) || "shared";
    const group = [
      "find",
      "discover",
      "connect",
      "flagPost",
      "hideUser",
      "nearby",
      "search",
      "route",
      "request",
      "accept",
      "publish",
      "car",
      "pin",
    ].includes(raw.action)
      ? raw.action
      : "common";
    const key = createHash("sha256")
      .update(
        (guest && (group === "request" || group === "route")
          ? ip
          : user?.uid || ip) + group,
      )
      .digest("hex");
    const ref = db.doc("users/_limits/windows/" + key);
    await db.runTransaction(async (t) => {
      const d = (await t.get(ref)).data(),
        now = Date.now();
      const next =
        d && d.until > now
          ? { until: d.until, count: d.count + 1 }
          : { until: now + 60000, count: 1 };
      check(
        next.count <=
          (group === "common"
            ? 80
            : group === "pin"
              ? 5
              : group === "car"
                ? 2
                : 12),
        "Түр хүлээгээд дахин оролдоно уу.",
      );
      t.set(ref, next);
    });
    if (raw.action === "discover")
      return stream(point.parse(raw.center), user?.uid || "", req.signal);
    if (!guest && raw.action === "delete")
      check(
        user && Date.now() / 1000 - user.auth_time < 300,
        "Дахин нэвтрээд устгана уу.",
      );
    return reply(
      await service(
        raw,
        user?.uid || "",
        user?.phone_number || "",
        !guest && user?.admin === true,
        form,
        guest,
      ),
    );
  } catch (e) {
    if (e instanceof Denied) return reply({ error: e.message }, 403);
    if (e instanceof ZodError)
      return reply({ error: "Оруулсан мэдээллээ шалгана уу." }, 400);
    console.error("Operation failed", e instanceof Error ? e.name : "unknown");
    return reply(
      { error: "Үйлчилгээтэй холбогдож чадсангүй. Дахин оролдоно уу." },
      503,
    );
  }
}
