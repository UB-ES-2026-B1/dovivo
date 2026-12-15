// US-21 Contactar con el anunciante
import { test as base, type Page } from "@playwright/test";
import { ROUTES, T, cards, test, expect, publishListing } from "./helpers";

// Only inside <main>: the footer has a "Contact us" link on every page (US-25).
const contactButton = (page: Page) => {
  const main = page.getByRole("main");
  return main
    .getByRole("button", { name: T.contact })
    .or(main.getByRole("link", { name: T.contact }))
    .first();
};

test.describe("US-21 Contactar con el anunciante (usuario con sesión)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(ROUTES.buy);
    await cards(page).first().click();
    await page.waitForURL(/\/properties\/[^/]+$/);
  });

  test("TC-064 enviar un mensaje al anunciante muestra confirmación", async ({
    page,
  }) => {
    await page
      .getByLabel("Message")
      .fill("Hola, ¿sigue disponible? (mensaje de prueba QA)");
    await page.getByRole("button", { name: /send message/i }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Message sent" }),
    ).toBeVisible();
  });

  test("TC-066 no se pueden enviar mensajes vacíos ni solo con espacios", async ({
    page,
  }) => {
    const message = page.getByLabel("Message");
    for (const texto of ["", "     "]) {
      await message.fill(texto);
      await page.getByRole("button", { name: /send message/i }).click();
      await expect(message).toHaveAttribute("aria-invalid", "true");
      await expect(
        page.getByRole("status").filter({ hasText: "Message sent" }),
      ).toHaveCount(0);
    }
  });
});

test("TC-067 no puedo escribir a un anuncio que he publicado yo", async ({
  page,
  user,
}) => {
  void user;
  await publishListing(page);
  const boton = contactButton(page);
  // El propietario no ve un botón activo: o está deshabilitado o se muestra el aviso.
  if ((await boton.count()) > 0) await expect(boton).toBeDisabled();
  else await expect(page.getByText(/this is your listing/i)).toBeVisible();
});

base(
  "TC-068 un visitante sin sesión es invitado a iniciar sesión al contactar",
  async ({ page }) => {
    await page.goto(ROUTES.buy);
    await cards(page).first().click();
    await page.waitForURL(/\/properties\/[^/]+$/);
    const ficha = new URL(page.url()).pathname;

    await contactButton(page).click();

    // Va al login y guarda la ficha para volver después (US-12.F2).
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);
    expect(new URL(page.url()).searchParams.get("callbackUrl")).toBe(ficha);
    await expect(
      page.getByRole("heading", { name: /sign in|iniciar sesi/i }),
    ).toBeVisible();
  },
);

test.fixme("TC-065 el anunciante recibe el email con enlace al anuncio", async () => {
  // Requiere un buzón de pruebas (p. ej. Mailpit/Ethereal) y el servicio T-16. Comprobar a mano de momento.
});

test.fixme("TC-069 mensaje largo y con caracteres especiales", async () => {
  // Exploratorio: definir con el PO el límite máximo de longitud.
});
