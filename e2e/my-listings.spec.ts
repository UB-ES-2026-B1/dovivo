// US-19 Manage my listings
import {
  ROUTES,
  test,
  expect,
  publishListing,
  newSession,
  expectShows,
} from "./helpers";

test.describe("US-19 Gestionar mis anuncios", () => {
  test("TC-076 mi listado muestra mis anuncios con su estado", async ({
    page,
  }) => {
    const { listing } = await publishListing(page);
    await page.goto(ROUTES.myListings);
    await expect(
      page.getByRole("link", { name: listing.title, exact: true }),
    ).toBeVisible();
  });

  test("TC-077 puedo editar los campos de un anuncio mío", async ({ page }) => {
    const { id } = await publishListing(page);
    await page.goto(ROUTES.editListing(id));
    const nueva = `Descripción editada ${Date.now()}`;
    await page.getByLabel(/^description/i).fill(nueva);
    await page.getByLabel(/^price/i).fill("1111");
    await page.getByRole("button", { name: /save changes/i }).click();
    // La página de edición también está bajo /my-listings: se espera a la lista con el aviso.
    await page.waitForURL(/\/my-listings\?/);
    await expect(page.getByRole("status")).toBeVisible();
    await page.goto(`/properties/${id}`);
    await expectShows(page, nueva);
  });

  test("TC-078 / TC-079 eliminar pide confirmación y el anuncio desaparece de la búsqueda", async ({
    page,
  }) => {
    const { id, listing } = await publishListing(page);
    await page.goto(ROUTES.myListings);
    const dialog = page.getByRole("dialog");
    const deleteLink = page.getByRole("link", {
      name: `Delete "${listing.title}"`,
    });

    // Cancelar no elimina
    await deleteLink.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("link", { name: listing.title, exact: true }),
    ).toBeVisible();

    // Confirmar sí elimina
    await deleteLink.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Delete listing" }).click();
    await expect(
      page.getByRole("link", { name: listing.title, exact: true }),
    ).toHaveCount(0);

    // La ficha ya no existe (con loading.tsx el HTTP es 200, como en TC-032)
    await page.goto(`/properties/${id}`);
    await expect(
      page.getByRole("heading", { name: /couldn.t find this home/i }),
    ).toBeVisible();
    await page.goto(listing.operation === "RENT" ? ROUTES.rent : ROUTES.buy);
    await expect(page.locator(`a[href="/properties/${id}"]`)).toHaveCount(0);
  });

  test("TC-080 un usuario no puede editar ni eliminar el anuncio de otro", async ({
    page,
    browser,
  }) => {
    const { id } = await publishListing(page); // anuncio del usuario A
    const b = await newSession(browser); // usuario B
    await b.page.goto(ROUTES.editListing(id));
    // Espera a que cargue algo (not-found, login o aviso) antes de comprobar que falta el formulario.
    await expect(b.page.locator("h1")).toBeVisible();
    // B no debe ver el formulario de edición del anuncio de A (la página se renderiza en el servidor).
    await expect(b.page.getByLabel(/^title/i)).toHaveCount(0);
    await expect(
      b.page.getByRole("button", { name: /save changes/i }),
    ).toHaveCount(0);

    // Ni el de borrado.
    await b.page.goto(`/my-listings/${id}/delete`);
    await expect(
      b.page.getByRole("button", { name: "Delete listing" }),
    ).toHaveCount(0);
  });
});
