// Run with local Firestore emulator and an isolated API server on port 3198.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import database from "../backend/db.ts";
import geo from "../backend/geo.ts";
import services from "../backend/service.ts";
const { db, users, drivers, createRide, rides } = database;
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8189");
assert.equal(db.projectId, "demo-hamtdaa");
const driver = randomUUID();
const browser = await chromium.launch({ channel: "msedge" });
try {
  const p = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 },
    permissions: ["geolocation"],
    geolocation: { latitude: 47.9188, longitude: 106.9176, accuracy: 12 },
  });
  p.setDefaultTimeout(30000);
  let path;
  p.on("request", (r) => {
    if (r.url().endsWith("/api") && r.postDataJSON()?.action === "request")
      path = r.postDataJSON().path;
  });
  p.on("response", (r) => {
    if (r.url().endsWith("/api"))
      console.log(r.request().postDataJSON().action, r.status());
  });
  p.on("pageerror", (e) => console.log(e.message.slice(0, 100)));
  await p.goto("http://127.0.0.1:3198");
  await p.locator("html[data-theme]").waitFor({ state: "attached" });
  const start = { lat: 47.9188, lng: 106.9176, label: "Төв" };
  const seed = rides.doc(driver);
  await users
    .doc(driver)
    .create({ disabled: false, blocked: [], name: "Туршилт" });
  await drivers.doc(driver).create({ verified: true, capacity: 4 });
  await seed.create({
    ...geo.listing(
      { from: start, to: { ...start, label: "Тест" } },
      { share: true, duration: 15, message: "Тест" },
    ),
    driver,
    seats: 2,
    state: "open",
    at: Date.now(),
    expires: Date.now() + 120000,
  });
  await p.getByRole("button", { name: "Туршилт · Тест" }).waitFor();
  await seed.delete();
  await p.locator(".person-pin").waitFor({ state: "detached" });
  await p.getByText("Зорчилт", { exact: true }).click();
  await p.locator(".trips .location-dot").waitFor();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: "review/trips-after-empty.png" });
  await p.getByText("Чиглэл хайх", { exact: true }).click();
  await p.getByText("Чиглэлээ нийтлэх", { exact: true }).click();

  await p.getByRole("textbox", { name: "Очих газар" }).fill("Зайсан толгой");
  await p.locator(".options button").first().click();
  for (const box of await p.getByRole("checkbox").all()) await box.check();
  await p.getByText("Нийтлэх", { exact: true }).click();
  await p.getByText("Цуцлах", { exact: true }).waitFor();

  const id = await createRide(driver, path, 2, undefined, 0, {
    share: true,
    duration: 15,
    message: "Туршилтын жолооч",
  });
  const found = await services.service(
    { action: "find", id },
    driver,
    "test",
    false,
  );
  assert.ok(found.length > 0);
  assert.ok(found[0].area);
  assert.notEqual(found[0].area.from.lat, path.from.lat);
  await p.getByText("Нүүр", { exact: true }).click();
  await p.getByText("Зорчилт", { exact: true }).click();
  await p.getByText("Нүүр", { exact: true }).click();
  await p.locator(".person-pin").first().click();
  await p.getByText("Холбогдох", { exact: true }).waitFor();
  await p.waitForTimeout(1800);
  await p.screenshot({ path: "review/nearby-card.png" });
  await p.getByText("Холбогдох", { exact: true }).click();
  await p.getByText("Утасны дугаар", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Хаах" }).click();
  await p.getByText("Зорчилт", { exact: true }).click();
  await p.locator(".match-pin").first().waitFor();
  assert.equal(await p.locator(".match-pin").count(), 2);
  await p.locator(".route-summary strong").waitFor();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: "review/trips-after-active.png" });
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [375, 812],
    [430, 932],
    [768, 1024],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(1200);
    const size = await p.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return {
        map: Math.round((box(".map").height / innerHeight) * 100),
        over: document.documentElement.scrollWidth - innerWidth,
        footer: Math.round(box(".trip-footer").bottom),
        nav: box("nav").top,
        panel:
          document.querySelector(".panel").scrollWidth -
          document.querySelector(".panel").clientWidth,
      };
    });
    console.log(width, size);
    assert.ok(size.over <= 0 && size.panel <= 0);
    if (width < 800) {
      assert.ok(size.map >= 45 && size.map <= 55);
      assert.ok(size.footer <= size.nav);
    }
    if (width === 320 || width === 1440)
      await p.screenshot({ path: "review/trips-" + width + ".png" });
  }
  await p.setViewportSize({ width: 390, height: 844 });
  const handle = p.locator(".handle");
  await handle.click();
  assert.equal(await p.locator("main").getAttribute("data-sheet"), "collapsed");
  await handle.click();
  await handle.press("ArrowUp");
  assert.equal(await p.locator("main").getAttribute("data-sheet"), "expanded");
  await handle.click();
  await p.getByText("Цуцлах", { exact: true }).click();
  await p.getByText("Цуцалсан", { exact: false }).waitFor();
  await p.locator(".trip-history summary").first().click();
  await p.locator(".trip-detail").first().waitFor();
  await p.waitForTimeout(1600);
  await p.screenshot({ path: "review/trips-history.png" });
  await p.getByText("Профайл").click();
  p.on("dialog", (d) => d.accept());
  await p.getByText("Зочны эрх устгах").click();
  await p.getByRole("button", { name: "Зорчигч", exact: true }).waitFor();
  await p.unrouteAll({ behavior: "wait" });
  console.log("matching and publication passed");
} finally {
  await browser.close();
  for (const d of (await rides.where("driver", "==", driver).get()).docs)
    await d.ref.delete();
  await drivers.doc(driver).delete();
  await users.doc(driver).delete();
  await db.terminate();
}
