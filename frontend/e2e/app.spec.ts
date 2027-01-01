import { expect, test } from "@playwright/test";

const e2eUsername = process.env.E2E_USERNAME ?? "hema";
const e2ePassword = process.env.E2E_PASSWORD ?? "hema1234";

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    )
    .toBe(true);
}

async function expectMobileFormControlsAtLeast16px(page: import("@playwright/test").Page) {
  await expect
    .poll(() =>
      page.locator("input, select, textarea").evaluateAll((controls) =>
        controls.every((control) => getComputedStyle(control).fontSize === "16px"),
      ),
    )
    .toBe(true);
}

async function expectTemporalControlsWebKitSafe(page: import("@playwright/test").Page) {
  await expect
    .poll(() =>
      page.locator('input[type="date"], input[type="month"]').evaluateAll((controls) =>
        controls.every((control) => {
          const style = getComputedStyle(control);
          return style.padding === "0px" && Number.parseFloat(style.minHeight) >= 44;
        }),
      ),
    )
    .toBe(true);
}

async function expectDateFieldsMatchInputHeight(page: import("@playwright/test").Page) {
  await expect
    .poll(() =>
      page.locator("input, select").evaluateAll((controls) => {
        const heights = new Set(controls.map((control) => Math.round(control.getBoundingClientRect().height)));
        return heights.size === 1 && heights.has(44);
      }),
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByLabel("Username").fill(e2eUsername);
  await page.getByLabel("Password").fill(e2ePassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
test("shows dashboard KPIs and P&L", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Sales", { exact: true })).toBeVisible();
  await expect(page.getByText("Operating profit", { exact: true })).toBeVisible();
  await expect(page.getByText("Unsold items", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Needs attention", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Inventory ageing" })).toBeVisible();
  await expect(page.getByText("0–90 days", { exact: true })).toBeVisible();
  await expect(page.getByText("271+ days", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "12-month P&L" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show detailed reports" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Monthly P&L" })).toHaveCount(0);
});

test.describe("dashboard chart touch behavior", () => {
test.use({ serviceWorkers: "block" });
test("shows the compact 12-month P&L chart in detailed reports", async ({ page }, testInfo) => {
  await page.getByRole("button", { name: "Show detailed reports" }).click();
  await expect(page.getByRole("heading", { name: "12-month P&L" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Monthly P&L" })).toBeVisible();
  await expect(page.getByText("Sales revenue")).toBeVisible();
  const chart = page.getByRole("img", { name: "12-month net operating profit bar chart" });
  if (await chart.count()) {
    await expect(chart).toBeVisible();
    await expect(chart.locator("svg")).toBeVisible();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    if (testInfo.project.name !== "chromium") {
      await chart.locator(".recharts-bar-rectangle path, .recharts-bar-rectangle rect").first().click();
      await expect(page.locator(".chart-selection")).toBeVisible();
    } else {
      await chart.focus();
      await chart.press("ArrowRight");
      await expect(page.locator(".chart-selection")).toBeVisible();
    }
  }
  else await expect(page.getByText("No profit history yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Inventory ageing" })).toHaveCount(1);
});
});

test("navigates between primary pages", async ({ page }) => {
  await page.getByRole("link", { name: "Entries" }).click();
  await expect(page.getByRole("heading", { name: "Entries" })).toBeVisible();
  await page.getByRole("tab", { name: "Expenses" }).click();
  await expect(page.getByRole("heading", { name: "Record expense" })).toBeVisible();
  await page.getByRole("link", { name: "Inventory" }).click();
  await expect(page.getByRole("heading", { name: "Inventory", exact: true })).toBeVisible();
});

test("opens archived sales and expenses as history-only", async ({ page }) => {
  await page.getByRole("link", { name: "Entries" }).click();
  await page.getByLabel("Total sales amount").fill("100");
  await page.getByRole("button", { name: "Save sales" }).click();
  await page.getByRole("button", { name: /2026-/ }).first().click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await page.getByLabel("View").selectOption("archived");
  await page.getByRole("button", { name: /2026-/ }).first().click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(page.getByRole("button", { name: "‹ Edit sale" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await page.getByRole("button", { name: "Close dialog" }).click();

  await page.getByRole("tab", { name: "Expenses" }).click();
  const expenseDescription = `Archived test expense ${Date.now()}`;
  await page.getByLabel("Description").fill(expenseDescription);
  await page.getByLabel("Amount").fill("50");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.getByRole("button", { name: expenseDescription }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await page.getByLabel("View").selectOption("archived");
  await expect(page.getByText(expenseDescription, { exact: true })).toBeVisible();
  await page.locator("button.list-button").filter({ hasText: expenseDescription }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(page.getByRole("button", { name: "‹ Edit expense" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
});

test("shows authenticated build diagnostics outside primary navigation", async ({ page }) => {
  await page.goto("/diagnostics", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Diagnostics" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Frontend" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "API" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Diagnostics" })).toHaveCount(0);
});

test("keeps date and month fields inside mobile layouts", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  await expect(page.locator(".dashboard-month-selector input")).toBeVisible();
  await expectMobileFormControlsAtLeast16px(page);
  await expectTemporalControlsWebKitSafe(page);
  await expectDateFieldsMatchInputHeight(page);
  await expectNoHorizontalOverflow(page);

  await page.getByRole("link", { name: "Entries" }).click();
  await expect(page.locator('input[type="date"]')).toBeVisible();
  await expectMobileFormControlsAtLeast16px(page);
  await expectTemporalControlsWebKitSafe(page);
  await expectDateFieldsMatchInputHeight(page);
  await expectNoHorizontalOverflow(page);

  await page.getByRole("tab", { name: "Expenses" }).click();
  await expect(page.locator('input[type="date"]')).toBeVisible();
  await expectMobileFormControlsAtLeast16px(page);
  await expectTemporalControlsWebKitSafe(page);
  await expectDateFieldsMatchInputHeight(page);
  await expectNoHorizontalOverflow(page);

  await page.getByRole("link", { name: "Inventory" }).click();
  await expect(page.locator('input[type="date"]')).toBeVisible();
  await expectMobileFormControlsAtLeast16px(page);
  await expectTemporalControlsWebKitSafe(page);
  await expectNoHorizontalOverflow(page);
});

test("keeps date and month fields compact on iPad in either orientation", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "ipad", "This assertion verifies the iPad touch viewport.");
  for (const viewport of [{ width: 834, height: 1194 }, { width: 1194, height: 834 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await expectTemporalControlsWebKitSafe(page);
    await expectNoHorizontalOverflow(page);

    await page.getByRole("link", { name: "Entries" }).click();
    await expectTemporalControlsWebKitSafe(page);
    await expectNoHorizontalOverflow(page);
  }
});

test("keeps login controls at 16px on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/", { waitUntil: "networkidle" });
  await expectMobileFormControlsAtLeast16px(page);
  await expect(page.getByLabel("Password")).toHaveCSS("font-size", "16px");
});

test("keeps bottom navigation at the viewport edge after keyboard dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/inventory", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Item code" }).focus();
  await page.evaluate(() => {
    window.visualViewport?.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(() =>
      page.locator(".bottom-nav").evaluate((nav) => {
        const bottom = nav.getBoundingClientRect().bottom;
        return Math.abs(window.innerHeight - bottom) < 1;
      }),
    )
    .toBe(true);
});

test("validates the inventory entry flow", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const itemCode = `PW-${Date.now()}`;
  await page.getByRole("textbox", { name: "Item code" }).fill(itemCode);
  await page.getByRole("textbox", { name: "Purchase price" }).fill("500");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.locator(".list-button").filter({ hasText: itemCode })).toBeVisible();
});

test("uses one reverse sale action for sold inventory", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const itemCode = `REVERSE-${Date.now()}`;
  await page.getByRole("textbox", { name: "Item code" }).fill(itemCode);
  await page.getByRole("textbox", { name: "Purchase price" }).fill("500");
  await page.getByRole("button", { name: "Add item" }).click();
  const row = page.locator(".list-button").filter({ hasText: itemCode });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Mark sold" }).click();
  await expect(row.getByRole("button", { name: "Confirm sale" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reverse sale" })).toHaveCount(0);
  await page.waitForTimeout(350);
  await row.getByRole("button", { name: "Confirm sale" }).click();
  await page.getByLabel("Status").selectOption("SOLD");
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByRole("button", { name: "Reverse sale" })).toHaveCount(1);
  await page.getByRole("button", { name: "Reverse sale" }).click();
  await page.getByRole("textbox", { name: /Reason/ }).fill("Customer requested reversal");
  await page.getByRole("button", { name: "Confirm reversal" }).click();
  await expect(page.getByText("Sale reversed; correct daily sales separately if needed")).toBeVisible();
});

test("cancels an unconfirmed inventory sale after five seconds", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const itemCode = `EXPIRE-${Date.now()}`;
  await page.getByRole("textbox", { name: "Item code" }).fill(itemCode);
  await page.getByRole("textbox", { name: "Purchase price" }).fill("500");
  await page.getByRole("button", { name: "Add item" }).click();
  const row = page.locator(".list-button").filter({ hasText: itemCode });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Mark sold" }).click();
  await expect(row.getByRole("button", { name: "Confirm sale" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Mark sold" })).toBeVisible({ timeout: 6000 });
  await expect(row).toBeVisible();
});

test("tracks overlapping inventory sales and restores focus after failure", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const codes = [`OVERLAP-A-${Date.now()}`, `OVERLAP-B-${Date.now()}`];
  for (const itemCode of codes) {
    await page.getByRole("textbox", { name: "Item code" }).fill(itemCode);
    await page.getByRole("textbox", { name: "Purchase price" }).fill("500");
    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.locator(".list-button").filter({ hasText: itemCode })).toBeVisible();
  }
  const rows = codes.map((itemCode) => page.locator(".list-button").filter({ hasText: itemCode }));
  const routes: Array<import("@playwright/test").Route> = [];
  await page.route("**/api/v1/inventory/*/sell", async (route) => {
    routes.push(route);
  });
  for (const row of rows) {
    await row.getByRole("button", { name: "Mark sold" }).click();
    await page.waitForTimeout(350);
    await row.getByRole("button", { name: "Confirm sale" }).click();
  }
  await expect(rows[0].getByRole("button", { name: "Saving…" })).toBeVisible();
  await expect(rows[1].getByRole("button", { name: "Saving…" })).toBeVisible();
  expect(routes).toHaveLength(2);
  await routes[1].fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: "Sale conflict" }) });
  await expect(rows[1].getByRole("button", { name: "Mark sold" })).toBeFocused();
  await expect(rows[0].getByRole("button", { name: "Saving…" })).toBeVisible();
  await routes[0].fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: "Sale conflict" }) });
  await expect(rows[0].getByRole("button", { name: "Mark sold" })).toBeEnabled();
});

test("supports rapid inventory entry from the keyboard", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const itemCode = `RAPID ${Date.now()}`;
  const code = page.getByRole("textbox", { name: "Item code" });
  const price = page.getByRole("textbox", { name: "Purchase price" });
  const date = page.getByLabel("Purchase date");
  const initialDate = await date.inputValue();

  await code.fill(itemCode);
  await code.press("Enter");
  await expect(price).toBeFocused();
  await price.fill("500");
  await price.press("Enter");

  await page.getByRole("textbox", { name: "Search" }).fill(itemCode.replace(/\s/g, "").slice(-4));
  await expect(page.locator(".list-button").filter({ hasText: itemCode.replace(/\s/g, "") })).toBeVisible();
  await expect(code).toHaveValue("");
  await expect(price).toHaveValue("");
  await expect(date).toHaveValue(initialDate);
  await expect(code).toBeFocused();
});

test("opens inventory history without a blank modal", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const itemCode = `HISTORY-${Date.now()}`;
  await page.getByRole("textbox", { name: "Item code" }).fill(itemCode);
  await page.getByRole("textbox", { name: "Purchase price" }).fill("500");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.locator(".list-button").filter({ hasText: itemCode })).toBeVisible();

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.locator(".list-button").filter({ hasText: itemCode }).click();
  const historyResponsePromise = page.waitForResponse((response) => response.url().includes("/history") && response.ok());
  await page.getByRole("button", { name: "History", exact: true }).click();
  const historyResponse = await historyResponsePromise;
  const history = await historyResponse.json();
  const recordedAt = history.entries[0].recorded_at as string;
  const expectedRecordedAt = new Date(recordedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(page.getByText(/Purchased/)).toBeVisible();
  await expect(page.locator(".history-event small").filter({ hasText: `Recorded ${expectedRecordedAt}` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("keeps inventory purchase price focused while editing", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  const itemCode = `FOCUS-${Date.now()}`;
  await page.getByRole("textbox", { name: "Item code" }).fill(itemCode);
  await page.getByRole("textbox", { name: "Purchase price" }).fill("500");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.locator(".list-button").filter({ hasText: itemCode })).toBeVisible();

  await page.locator(".list-button").filter({ hasText: itemCode }).click();
  const price = page.getByRole("dialog").getByRole("textbox", { name: "Purchase price" });
  await price.fill("600");
  await expect(price).toBeFocused();
});

test("uses a 2x2 inventory toolbar on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Inventory" }).click();
  const toolbar = page.locator(".inventory-toolbar");
  await expect(toolbar).toHaveCSS("grid-template-columns", "174px 174px");
  await expect(toolbar.locator(".search-field")).toHaveCSS("grid-column", "auto");
  await expect(toolbar.locator("label")).toHaveCount(2);
  await expect(toolbar.locator("button, a")).toHaveCount(0);
  await expect(toolbar).toHaveCSS("grid-auto-flow", "row");
  await expectNoHorizontalOverflow(page);
});

test("defaults inventory status to in stock", async ({ page }) => {
  await page.getByRole("link", { name: "Inventory" }).click();
  await expect(page.getByLabel("Status")).toHaveValue("IN_STOCK");
});

test("uses the inventory workspace pattern for Entries across orientations", async ({ page }) => {
  await page.getByRole("link", { name: "Entries" }).click();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
    { width: 834, height: 1194 },
    { width: 1194, height: 834 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expectNoHorizontalOverflow(page);
    await expect(page.locator(".entries-workspace")).toBeVisible();
    await expect(page.locator('input[type="date"]')).toBeVisible();
    const layout = await page.locator(".entries-workspace").evaluate((element) => {
      const style = getComputedStyle(element);
      const entry = getComputedStyle(element.querySelector(".entries-entry")!);
      return { columns: style.gridTemplateColumns, position: entry.position };
    });
    if (viewport.width >= 900) {
      expect(layout.columns).toMatch(/^\s*360px\s/);
      expect(layout.position).toBe("sticky");
    }
  }
});

test("keeps the Sales report month independent from the entry date", async ({ page }) => {
  await page.getByRole("link", { name: "Entries" }).click();
  const reportMonth = page.getByLabel("Month");
  const entryDate = page.getByLabel("Date");
  const initialMonth = await reportMonth.inputValue();
  await entryDate.fill("2026-02-14");
  await expect(reportMonth).toHaveValue(initialMonth);
  await expect(entryDate).toHaveValue("2026-02-14");
});

test("sizes Entries filters to their context", async ({ page }) => {
  await page.getByRole("link", { name: "Entries" }).click();
  for (const viewport of [{ width: 390, height: 844 }, { width: 620, height: 900 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    const month = page.locator(".entries-filter-month input");
    const view = page.locator(".entries-filter-view select");
    if (viewport.width <= 520) {
      await expect(month).toHaveCSS("width", "174px");
      await expect(view).toHaveCSS("width", "174px");
    } else {
      await expect(month).toHaveCSS("width", "190px");
      await expect(view).toHaveCSS("width", "180px");
    }
    await expectNoHorizontalOverflow(page);
  }
  await page.getByRole("tab", { name: "Expenses" }).click();
  await expect(page.locator(".entries-filter-view select")).toHaveCSS("width", "180px");
});
