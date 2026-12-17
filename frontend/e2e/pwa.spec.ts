import { expect, test } from "@playwright/test";

test("installs a complete release cache, retires the shared-cache fixture, and serves the app shell offline", async ({ page, context }) => {
  await page.goto("/sw.js", { waitUntil: "networkidle" });
  await page.evaluate(async () => { await caches.open("fashion-hub-static-v1"); });
  await page.goto("/", { waitUntil: "networkidle" });

  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return Boolean(registration?.active);
  })).toBe(true);
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).some((name) => name.startsWith("fashion-hub-release-")))).toBe(true);
  await expect.poll(() => page.evaluate(async () => !(await caches.keys()).includes("fashion-hub-static-v1"))).toBe(true);

  await context.setOffline(true);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle("Store Manager");
  await expect(page.locator("#root")).not.toBeEmpty();
  const apiResult = await page.evaluate(async () => {
    try { await fetch("/api/v1/reports/dashboard"); return "available"; }
    catch { return "offline"; }
  });
  expect(apiResult).toBe("offline");
});
