import { expect, test } from "@playwright/test";
import { computeTotalAdditionalCharges } from "../src/lib/bookingTime";
import { getConfiguredPartyFee } from "../src/lib/partyFee";
import {
  guestValidationMessage,
  presentGuestFieldErrors,
  presentServerErrorMessage,
} from "../src/lib/guestValidationMessages";

test.beforeEach(async ({ page }) => {
  await page.route("http://127.0.0.1:54321/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/functions/v1/availability")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ available: true, upcoming: [], conflicts: [] }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    });
  });
});

for (const width of [390, 1440]) {
  test(`public booking validates input and fits ${width}px viewport`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/krib-1");

    await page.getByRole("button", { name: "Request Reservation" }).first()
      .click();
    await expect(
      page.getByRole("heading", { name: "Choose your stay date" }),
    ).toBeVisible();

    const continueButton = page.getByRole("button", { name: "Continue" })
      .filter({ visible: true }).first();
    await continueButton.click();
    await expect(
      page.getByText("Please select a valid future arrival date.")
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Choose your stay date" }),
    ).toBeVisible();

    const enabledDate = page.locator(
      'button[aria-pressed][aria-disabled="false"]:visible',
    ).last();
    await enabledDate.click();
    await continueButton.click();
    await expect(
      page.getByRole("heading", { name: "Who's joining your stay?" }),
    ).toBeVisible();

    await continueButton.click();
    await expect(
      page.getByRole("heading", { name: "A few details about you" }),
    ).toBeVisible();
    await continueButton.click();

    const fullName = page.getByRole("textbox", { name: "Full Name *" });
    await expect(fullName).toBeFocused();
    await fullName.fill("A");
    await fullName.blur();
    await expect(fullName).toHaveAttribute("aria-invalid", "true");
    await expect(fullName).toHaveAttribute("aria-describedby", /-error$/);
    await expect(
      page.getByText(
        "Enter a valid full name.",
      ).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "A few details about you" }),
    ).toBeVisible();
    await continueButton.click();
    await expect(fullName).toBeFocused();
    await expect(
      page.getByRole("heading", { name: "A few details about you" }),
    ).toBeVisible();

    await fullName.fill("Ada Lovelace");
    await expect(
      page.getByText(
        "Enter a valid full name.",
      ).filter({ visible: true }),
    ).toHaveCount(0);

    const email = page.getByRole("textbox", { name: "Email Address *" })
      .filter({ visible: true });
    await email.fill("not-an-email");
    await email.blur();
    await expect(
      page.getByText("Enter a valid email address.")
        .filter({ visible: true }),
    ).toBeVisible();
    await email.fill("ada@example.com");
    await expect(
      page.getByText("Enter a valid email address.")
        .filter({ visible: true }),
    ).toHaveCount(0);

    const phone = page.getByRole("textbox", { name: "Phone Number *" })
      .filter({ visible: true });
    await phone.fill("123");
    await phone.blur();
    await expect(
      page.getByText(
        "Enter a valid phone number.",
      ).filter({ visible: true }),
    ).toBeVisible();
    await phone.fill("09123456789");
    await expect(
      page.getByText(
        "Enter a valid phone number.",
      ).filter({ visible: true }),
    ).toHaveCount(0);

    const consentCheckbox = page.getByRole("checkbox", {
      name: /I agree to the Terms & Conditions/,
    }).filter({ visible: true });
    await page.locator("label").filter({ has: consentCheckbox })
      .filter({ visible: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Terms & Privacy review" }),
    ).toBeVisible();

    const duplicateIds = await page.locator("input[id], textarea[id]")
      .evaluateAll((controls) => {
        const counts = new Map<string, number>();
        for (const control of controls) {
          counts.set(control.id, (counts.get(control.id) ?? 0) + 1);
        }
        return [...counts].filter(([, count]) => count > 1).map(([id]) => id);
      });
    expect(duplicateIds).toEqual([]);
    const pageWidth = await page.locator("html").evaluate((element) =>
      element.scrollWidth
    );
    expect(pageWidth).toBeLessThanOrEqual(width);
  });
}

test("server field errors and unknown failures use safe guest-facing messages", () => {
  expect(
    presentGuestFieldErrors({ phone: "A verbose backend message with details." }),
  ).toEqual({ phone: "Enter a valid phone number." });
  expect(guestValidationMessage("terms_accepted")).toBe(
    "Please review and accept the required terms.",
  );
  expect(presentServerErrorMessage("VALIDATION_ERROR")).toBe(
    "Please check the highlighted fields.",
  );
  const unknown = presentServerErrorMessage("INTERNAL_ERROR");
  expect(unknown).toBe("We couldn't complete your request. Please try again.");
  expect(unknown).not.toContain("INTERNAL_ERROR");
});

test("configured party fees are used for both villas and invalid settings fail closed", () => {
  const amount = getConfiguredPartyFee(7200);
  if (amount === undefined) throw new Error("Configured party fee was rejected");
  expect(amount).toBe(7200);
  expect(getConfiguredPartyFee(undefined)).toBeUndefined();
  expect(getConfiguredPartyFee("7200")).toBeUndefined();
  expect(getConfiguredPartyFee(-1)).toBeUndefined();

  for (const villaId of ["krib-1", "krib-2"]) {
    expect(computeTotalAdditionalCharges(villaId, 25, true, amount!)).toEqual({
      additionalGuestFee: 0,
      partyFee: amount,
      total: amount,
    });
  }
});
