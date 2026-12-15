import { test } from "node:test";
import assert from "node:assert/strict";
import { getAuth } from "firebase-admin/auth";
import { app } from "../backend/db";
test("phone verification and admin custom claim on Auth emulator", async () => {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.equal(host, "127.0.0.1:9198");
  assert.equal(process.env.GCLOUD_PROJECT, "demo-hamtdaa");
  const base = "http://" + host;
  async function call(endpoint: string, data: object) {
    return fetch(
      base +
        "/identitytoolkit.googleapis.com/v1/accounts:" +
        endpoint +
        "?key=demo",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      },
    );
  }
  const phoneNumber = "+97690000000";
  const { sessionInfo } = await (
    await call("sendVerificationCode", {
      phoneNumber,
      recaptchaToken: "emulator",
    })
  ).json();
  assert.ok(sessionInfo);
  const codes = await (
    await fetch(base + "/emulator/v1/projects/demo-hamtdaa/verificationCodes")
  ).json();
  const code = codes.verificationCodes.find(
    (x: { sessionInfo: string }) => x.sessionInfo === sessionInfo,
  ).code;
  assert.equal(
    (await call("signInWithPhoneNumber", { sessionInfo, code: "invalid" })).ok,
    false,
  );
  const { idToken } = await (
    await call("signInWithPhoneNumber", { sessionInfo, code })
  ).json();
  const auth = getAuth(app);
  const token = await auth.verifyIdToken(idToken, true);
  assert.equal(token.firebase.sign_in_provider, "phone");
  assert.equal(token.phone_number, phoneNumber);
  await auth.setCustomUserClaims(token.uid, { admin: true });
  assert.equal((await auth.getUser(token.uid)).customClaims?.admin, true);
  await auth.deleteUser(token.uid);
  await assert.rejects(auth.verifyIdToken(idToken, true));
});
