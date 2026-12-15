// US-16 Búsquedas guardadas y alertas
import { test as anon, type Page } from "@playwright/test";
import { cards, expect, newUser, test } from "./helpers";

async function guardar(page: Page, search: string, name: string) {
  await page.goto(`/saved-searches/new?${search}`);
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Save search" }).click();
  await expect(page.getByText(`"${name}" is saved.`)).toBeVisible();
}

anon("US-16 la lista sin sesión lleva al login", async ({ page }) => {
  await page.goto("/saved-searches");
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fsaved-searches$/);
});

anon(
  "US-16 un visitante no pierde la búsqueda al crear su cuenta",
  async ({ page }) => {
    await page.goto("/rent?city=Barcelona&bedrooms=2&sort=price-asc");
    await page.getByRole("link", { name: "Save this search" }).click();
    await expect(page).toHaveURL(/\/login\?/);
    const href = await page
      .getByRole("link", { name: "Create one" })
      .getAttribute("href");
    const user = newUser("cerca");
    await page.goto(href!);
    await page.getByLabel(/name/i).first().fill(user.name);
    await page
      .getByLabel(/e-?mail/i)
      .first()
      .fill(user.email);
    await page
      .getByLabel(/password/i)
      .first()
      .fill(user.password);
    await page.locator('main button[type="submit"]').click();
    await expect(page).toHaveURL(
      /\/saved-searches\/new\?city=Barcelona&bedrooms=2&operation=rent$/,
    );
    await expect(page.locator("main")).toContainText("2+ bedrooms");
  },
);

test.describe("US-16 Búsquedas guardadas", () => {
  test("guardar desde el listado y volver a abrirla", async ({ page }) => {
    const url = /\/rent\?city=Barcelona&type=apartment&maxPrice=1500$/;
    await page.goto(
      "/rent?city=Barcelona&type=apartment&maxPrice=1500&sort=price-asc",
    );
    await page.getByRole("link", { name: "Save this search" }).click();
    await page.getByLabel("Name").fill("");
    await page.getByRole("button", { name: "Save search" }).click();
    await expect(page.getByText("Give the search a name")).toBeVisible();
    await page.getByLabel("Name").fill("Pis a Barcelona");
    await page.getByRole("button", { name: "Save search" }).click();
    await expect(page.getByText('"Pis a Barcelona" is saved.')).toBeVisible();

    await page.getByRole("link", { name: "My saved searches" }).click();
    await expect(page.getByText("Status: Alerts on")).toBeVisible();
    await page.getByRole("link", { name: /^See homes for/ }).click();
    await expect(page).toHaveURL(url);
    await expect(cards(page).first()).toBeVisible();
  });

  test("guardar las preferencias aplicadas conserva tipos y provincia", async ({
    page,
  }) => {
    await page.goto("/preferences");
    await page.getByLabel("Operation").selectOption("RENT");
    await page.getByLabel("Apartment").check();
    await page.getByLabel("House").check();
    await page.getByLabel("Province").selectOption("Barcelona");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Preferences saved.")).toBeVisible();

    await page.goto("/");
    const count = page.getByText(/^[\d,]+ results?$/);
    const total = await count.innerText();
    await page.getByRole("link", { name: "Save this search" }).click();
    await page.getByRole("button", { name: "Save search" }).click();
    await page.getByRole("link", { name: "Back to the results" }).click();
    await expect(page).toHaveURL(
      /\/rent\?province=Barcelona&type=apartment%2Chouse$/,
    );
    await expect(count).toHaveText(total);
    await expect(page.getByLabel("Property type")).toHaveValue(
      "APARTMENT,HOUSE",
    );
    await expect(page.getByLabel("Province")).toHaveValue("Barcelona");
  });

  test("editar, pausar los avisos y eliminar con confirmación", async ({
    page,
  }) => {
    await guardar(page, "city=Barcelona", "Primera");
    await page.goto("/saved-searches");

    await page.getByRole("button", { name: /^Pause alerts/ }).click();
    await expect(page.getByText("Alerts paused.")).toBeVisible();
    await expect(page.getByText("Status: Alerts off")).toBeVisible();
    await page.getByRole("button", { name: /^Turn on alerts/ }).click();
    await expect(page.getByText(/published from now on/)).toBeVisible();

    await page.getByRole("link", { name: /^Edit "/ }).click();
    await page.getByLabel("City").fill("");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Choose at least one filter.")).toBeVisible();
    await page.getByLabel("Name").fill("Segona");
    await page.getByLabel("With parking").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Search updated.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Segona" })).toBeVisible();

    await page.getByRole("link", { name: /^Delete "/ }).click();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page.getByRole("heading", { name: "Segona" })).toBeVisible();
    await page.getByRole("link", { name: /^Delete "/ }).click();
    await page.getByRole("button", { name: "Delete search" }).click();
    await expect(page.getByText("Search deleted.")).toBeVisible();
    await expect(page.getByText(/haven't saved any searches/)).toBeVisible();
  });

  test("páginas y límite de 20", async ({ page }) => {
    test.slow();
    for (let i = 1; i <= 20; i++) await guardar(page, "city=Vic", `Cerca ${i}`);
    await page.goto("/saved-searches/new?city=Vic");
    await page.getByRole("button", { name: "Save search" }).click();
    await expect(page.getByText(/up to 20 searches/)).toBeVisible();
    await page.getByRole("link", { name: "Manage saved searches" }).click();

    const names = page.locator("main h2");
    await expect(names).toHaveCount(10);
    await expect(names.first()).toHaveText("Cerca 20");
    await page.getByRole("link", { name: "Older searches" }).click();
    await expect(names.first()).toHaveText("Cerca 10");
    await expect(names).toHaveCount(10);
    await expect(
      page.getByRole("link", { name: "Older searches" }),
    ).toHaveCount(0);
  });
});
