import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    permissions: ["geolocation"],
    geolocation: { latitude: 47.9188, longitude: 106.9176, accuracy: 10 },
    viewport: { width: 390, height: 844 },
  });
  page.on("pageerror", (e) => console.log(e.name));
  page.on("console", (m) => {
    if (m.type() === "error")
      console.log(
        m
          .text()
          .replace(/AIza[\w-]+/g, "***")
          .slice(0, 130),
      );
  });
  await page.goto("http://127.0.0.1:3198");
  const dot = page.locator(".location-dot");
  await dot.waitFor({ timeout: 15000 });
  await page.locator(".area-control").click();
  const origin = page.getByRole("textbox", { name: "Миний байршил" });
  await page.waitForFunction(
    () =>
      document.querySelector('input[aria-label="Миний байршил"]').title !==
        "Миний байршил" &&
      document.querySelector('input[aria-label="Миний байршил"]').title.length >
        0,
    null,
    { timeout: 15000 },
  );
  console.log(await origin.inputValue());
  assert.equal(
    await dot.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(66, 133, 244)",
  );
  const box = await dot.boundingBox(),
    map = await page.locator(".map").boundingBox();
  assert.ok(
    Math.abs(box.x + box.width / 2 - map.x - map.width / 2) < 3 &&
      Math.abs(box.y + box.height / 2 - map.y - map.height / 2) < 3,
  );
  await origin.fill("Гараар сонгох");
  assert.equal(await origin.inputValue(), "Гараар сонгох");
  await page.getByRole("button", { name: "GPS ашиглах" }).click();
  await page.locator(".area-control").waitFor();
  await dot.waitFor();
  assert.equal(await dot.count(), 1);
  console.log("GPS dot and name passed");
} finally {
  await browser.close();
}
