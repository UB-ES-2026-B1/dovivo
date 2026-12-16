// US-15 Preferencias de búsqueda
import { test as anon, type Page } from "@playwright/test";
import { cards, expect, test } from "./helpers";

const notice = (page: Page) =>
  page.getByText(/showing homes that match your preferences/i);

async function guardar(page: Page) {
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();
}

anon("US-15 sin sesión redirige al login", async ({ page }) => {
  await page.goto("/preferences");
  await expect(page).toHaveURL(/\/login\?callbackUrl=/);
});

anon("US-15 un visitante no ve avisos de preferencias", async ({ page }) => {
  await page.goto("/");
  await expect(cards(page).first()).toBeVisible();
  await expect(page.locator('a[href="/preferences"]')).toHaveCount(0);
});

test.describe("US-15 Preferencias", () => {
  test("guardar, aplicar por defecto, ver todo y volver", async ({ page }) => {
    await page.goto("/preferences");
    await page.getByLabel("Operation").selectOption("RENT");
    await page.getByLabel("Apartment").check();
    await page.getByLabel("Max price (€)").fill("1.500");
    await guardar(page);

    await page.reload();
    await expect(page.getByLabel("Operation")).toHaveValue("RENT");
    await expect(page.getByLabel("Apartment")).toBeChecked();
    await expect(page.getByLabel("Max price (€)")).toHaveValue("1500");

    await page.goto("/");
    await expect(notice(page)).toContainText("For rent");
    await expect(notice(page)).toContainText("Apartment");
    await expect(cards(page).first()).toBeVisible();
    for (const text of await cards(page).allInnerTexts()) {
      expect(text).toContain("/month");
    }

    await page.getByRole("link", { name: "Show all homes" }).click();
    await expect(page).toHaveURL(/\?all=1$/);
    await expect(notice(page)).toHaveCount(0);
    await page.getByRole("link", { name: "Use my preferences" }).click();
    await expect(notice(page)).toBeVisible();
  });

  test("una búsqueda no usa las preferencias y limpiarla muestra todo", async ({
    page,
  }) => {
    await page.goto("/preferences");
    await page.getByLabel("Bedrooms (min)").fill("50");
    await guardar(page);

    await page.goto("/buy");
    await expect(page.getByText(/no listings match/i)).toBeVisible();

    await page.getByLabel("Max price (€)").fill("20000000");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/buy\?maxPrice=20000000$/);
    await expect(cards(page).first()).toBeVisible();

    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/\/buy\?all=1$/);
    await expect(cards(page).first()).toBeVisible();
  });

  test("precio mínimo mayor que el máximo: error y no se guarda", async ({
    page,
  }) => {
    await page.goto("/preferences");
    await page.getByLabel("Min price (€)").fill("900");
    await page.getByLabel("Max price (€)").fill("500");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByLabel("Max price (€)")).toBeFocused();
    await expect(page.getByLabel("Min price (€)")).toHaveValue("900");
    await page.reload();
    await expect(page.getByLabel("Min price (€)")).toHaveValue("");
  });

  test("borrar las preferencias", async ({ page }) => {
    await page.goto("/preferences");
    await page.getByLabel("City").fill("Barcelona");
    await guardar(page);
    await page.getByRole("button", { name: "Clear preferences" }).click();
    await expect(page.getByText("Preferences cleared.")).toBeVisible();
    await expect(page.getByLabel("City")).toHaveValue("");
    await page.goto("/");
    await expect(notice(page)).toHaveCount(0);
  });
});
