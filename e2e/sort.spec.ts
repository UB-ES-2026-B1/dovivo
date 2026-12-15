// US-11.F1 Selector de orden en el listado (/buy, /rent y la búsqueda con filtros).
import { test, expect, type Page } from "@playwright/test";
import { ROUTES, cards } from "./helpers";

const sortSelect = (page: Page) => page.getByLabel(/^sort by$/i);
const counter = (page: Page) => page.getByText(/^\d[\d,]* results?$/).first();
const loadMore = (page: Page) =>
  page.getByRole("button", { name: /^load more$/i });

/** Price of each card, in the order on screen ("1,250 €/month" → 1250). */
async function prices(page: Page): Promise<number[]> {
  const texts = await cards(page).evaluateAll((els) =>
    els.map((e) => (e as HTMLElement).innerText),
  );
  return texts.map((text) =>
    Number((/([\d.,]+)\s*€/.exec(text)?.[1] ?? "0").replace(/[.,]/g, "")),
  );
}

/** m² of each card; `null` when the card shows none. */
async function areas(page: Page): Promise<(number | null)[]> {
  const texts = await cards(page).evaluateAll((els) =>
    els.map((e) => (e as HTMLElement).innerText),
  );
  return texts.map((text) => {
    const match = /(\d[\d.,]*)\s*m²/.exec(text);
    return match?.[1] ? Number(match[1].replace(/[.,]/g, "")) : null;
  });
}

const isSorted = (list: number[], dir: "asc" | "desc") =>
  list.every(
    (v, i) =>
      i === 0 || (dir === "asc" ? list[i - 1]! <= v : list[i - 1]! >= v),
  );

test.describe("US-11 Selector de orden", () => {
  test("ordena por precio más bajo, lo deja en la URL y mantiene el contador", async ({
    page,
  }) => {
    await page.goto(ROUTES.rent);
    const total = await counter(page).innerText();
    await sortSelect(page).focus();
    await sortSelect(page).selectOption({ label: "Lowest price" });
    await expect(page).toHaveURL(/\/rent\?sort=price-asc$/);
    await expect(page.getByText("Sorting…")).toHaveCount(0);
    expect(isSorted(await prices(page), "asc")).toBe(true);
    await expect(counter(page)).toHaveText(total);
    // The focus stays on the select, so the keyboard user can keep choosing.
    await expect(sortSelect(page)).toBeFocused();
  });

  test("«Load more» sigue con el mismo orden y no repite anuncios", async ({
    page,
  }) => {
    await page.goto(`${ROUTES.buy}?sort=price-desc`);
    await expect(sortSelect(page)).toHaveValue("price-desc");
    for (let i = 0; i < 3; i++) {
      const before = await cards(page).count();
      await loadMore(page).click();
      await expect(cards(page)).not.toHaveCount(before);
    }
    const list = await prices(page);
    expect(list.length).toBeGreaterThan(20);
    expect(isSorted(list, "desc")).toBe(true);
    const hrefs = await cards(page).evaluateAll((els) =>
      els.map((e) => e.getAttribute("href")),
    );
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  test("al cambiar el orden vuelve a la primera página", async ({ page }) => {
    await page.goto(ROUTES.buy);
    await loadMore(page).click();
    await expect(cards(page)).toHaveCount(40);
    await sortSelect(page).selectOption("area-desc");
    await expect(page).toHaveURL(/sort=area-desc/);
    await expect(cards(page)).toHaveCount(20);
    const list = await areas(page);
    const withArea = list.filter((a): a is number => a !== null);
    expect(isSorted(withArea, "desc")).toBe(true);
    // Listings without m² only at the end.
    const firstWithout = list.indexOf(null);
    if (firstWithout !== -1)
      expect(list.slice(firstWithout).every((a) => a === null)).toBe(true);
  });

  test("se combina con los filtros y «Clear filters» conserva el orden", async ({
    page,
  }) => {
    await page.goto(`${ROUTES.rent}?sort=price-asc`);
    const city = page.getByLabel(/^city$/i);
    await city.fill("Barcelona");
    await city.press("Enter");
    await expect(page).toHaveURL(/\/rent\?city=Barcelona&sort=price-asc$/);
    await expect(sortSelect(page)).toHaveValue("price-asc");
    expect(isSorted(await prices(page), "asc")).toBe(true);

    // A new order keeps the filters (and what is typed in the form).
    await sortSelect(page).selectOption("price-desc");
    await expect(page).toHaveURL(/\/rent\?city=Barcelona&sort=price-desc$/);
    await expect(city).toHaveValue("Barcelona");
    expect(isSorted(await prices(page), "desc")).toBe(true);

    await page.getByRole("link", { name: "Clear filters" }).first().click();
    await expect(page).toHaveURL(/\/rent\?sort=price-desc$/);
    await expect(city).toHaveValue("");
  });

  test("se conserva al recargar y al cambiar de pestaña; Atrás vuelve al orden anterior", async ({
    page,
  }) => {
    await page.goto(ROUTES.buy);
    await sortSelect(page).selectOption("price-asc");
    await expect(page).toHaveURL(/sort=price-asc/);
    await page.reload();
    await expect(sortSelect(page)).toHaveValue("price-asc");
    await page.getByRole("link", { name: "For rent" }).click();
    await expect(page).toHaveURL(/\/rent\?sort=price-asc$/);
    await expect(sortSelect(page)).toHaveValue("price-asc");
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/\/buy$/);
    await expect(sortSelect(page)).toHaveValue("newest");
  });

  test("un sort desconocido en la URL no rompe la página", async ({ page }) => {
    await page.goto(`${ROUTES.buy}?sort=cheapest`);
    await expect(page).toHaveURL(/\/buy$/);
    await expect(sortSelect(page)).toHaveValue("newest");
    await expect(cards(page).first()).toBeVisible();
  });

  test("funciona con teclado", async ({ page }) => {
    await page.goto(ROUTES.rent);
    // Tab from the Search button reaches the select (the results heading is not in the tab order).
    await page.getByRole("button", { name: /^search$/i }).focus();
    await page.keyboard.press("Tab");
    await expect(sortSelect(page)).toBeFocused();
    // How the arrows act on a select depends on the OS (macOS opens the list), so the option is
    // picked with selectOption, which fires the same change event as the keyboard.
    await sortSelect(page).selectOption("price-asc");
    await expect(page).toHaveURL(/sort=price-asc/);
    await expect(page.getByText("Sorting…")).toHaveCount(0);
    await expect(sortSelect(page)).toBeFocused();
  });

  test.describe("sin JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("el formulario GET ordena y lleva a la URL limpia", async ({
      page,
    }) => {
      await page.goto(`${ROUTES.rent}?city=Barcelona`);
      await expect(cards(page).first()).toBeVisible();
      await sortSelect(page).selectOption("price-asc");
      await page.getByRole("button", { name: /^sort$/i }).click();
      await expect(page).toHaveURL(/\/rent\?city=Barcelona&sort=price-asc$/);
      expect(isSorted(await prices(page), "asc")).toBe(true);
      await sortSelect(page).selectOption("newest");
      await page.getByRole("button", { name: /^sort$/i }).click();
      await expect(page).toHaveURL(/\/rent\?city=Barcelona$/);
    });
  });

  test.describe("móvil 360 px", () => {
    test.use({ viewport: { width: 360, height: 740 } });

    test("el selector cabe sin scroll horizontal", async ({ page }) => {
      await page.goto(`${ROUTES.buy}?sort=area-desc`);
      await expect(sortSelect(page)).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
});
