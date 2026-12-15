// US-07 Eliminar compte (US-07.F1: confirmar l'eliminació des del perfil)
import { expect, type Page } from "@playwright/test";

import { login, logoutControl, ROUTES, T, test } from "./helpers";

const deleteLink = (page: Page) =>
  page.getByRole("link", { name: "Delete my account" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Delete your account?" });
const confirmBox = (page: Page) =>
  page.getByRole("checkbox", { name: /I understand/ });
const deleteButton = (page: Page) =>
  page.getByRole("button", { name: "Delete my account" });

async function expectVisitorAtHome(page: Page) {
  await expect(page).toHaveURL(/\/\?account=deleted$/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Your account has been deleted." }),
  ).toBeVisible();
  await expect(logoutControl(page)).toBeHidden();
  // The session cookie is gone, not just rejected.
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name.includes("session-token"))).toBe(false);
}

async function expectAccountGone(page: Page, email: string, password: string) {
  await page.goto(ROUTES.profile);
  await expect(page).toHaveURL(new RegExp(ROUTES.login));
  await login(page, email, password);
  await expect(page.getByRole("alert").first()).toContainText(T.loginError);
}

test.describe("US-07 Eliminar compte", () => {
  test("a signed-in user never sees a stale deletion notice", async ({
    page,
  }) => {
    await page.goto("/?account=deleted");
    await expect(logoutControl(page)).toBeVisible();
    await expect(
      page.getByText("Your account has been deleted.", { exact: false }),
    ).toHaveCount(0);
  });

  test("el diálogo explica qué se pierde y se puede cancelar", async ({
    page,
  }) => {
    await page.goto(ROUTES.profile);
    await deleteLink(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText("can't be undone");
    await expect(dialog(page)).toContainText("listings");
    await expect(dialog(page)).toContainText("chats");
    // El foco empieza en Cancelar: Enter al abrir no borra nada.
    await expect(
      dialog(page).getByRole("button", { name: "Cancel" }),
    ).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(deleteLink(page)).toBeFocused();

    await deleteLink(page).click();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toBeHidden();
    await page.reload();
    await expect(logoutControl(page)).toBeVisible();
  });

  test("sin marcar la casilla no borra nada", async ({ page }) => {
    await page.goto(ROUTES.profile);
    await deleteLink(page).click();
    await deleteButton(page).click();
    await expect(dialog(page).getByRole("alert")).toContainText("Tick the box");
    await expect(confirmBox(page)).toHaveAttribute("aria-invalid", "true");

    // Al reabrir, el diálogo empieza limpio.
    await page.keyboard.press("Escape");
    await deleteLink(page).click();
    await expect(dialog(page).getByRole("alert")).toHaveCount(0);
    await expect(confirmBox(page)).not.toBeChecked();
  });

  test("confirmar borra la cuenta y vuelve al inicio como visitante", async ({
    page,
    user,
  }) => {
    await page.goto(ROUTES.profile);
    await deleteLink(page).click();
    await confirmBox(page).check();
    await deleteButton(page).click();
    await expectVisitorAtHome(page);

    // Atrás no enseña el perfil de antes.
    await page.goBack();
    await expect(page).not.toHaveURL(/\/profile$/);

    await expectAccountGone(page, user.email, user.password);
  });

  test("doble clic: una sola eliminación, sin errores", async ({
    page,
    user,
  }) => {
    await page.goto(ROUTES.profile);
    await deleteLink(page).click();
    await confirmBox(page).check();
    await deleteButton(page).dblclick();
    await expectVisitorAtHome(page);
    await expectAccountGone(page, user.email, user.password);
  });

  test("sin JavaScript: página de confirmación y borrado", async ({
    browser,
    page,
    user,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
    });
    const noJs = await context.newPage();
    await noJs.goto(ROUTES.profile);
    await deleteLink(noJs).click();
    await expect(noJs).toHaveURL(/\/profile\/delete$/);
    await expect(
      noJs.getByRole("heading", { name: "Delete your account?" }),
    ).toBeVisible();

    await deleteButton(noJs).click();
    await expect(noJs.getByRole("alert")).toContainText("Tick the box");

    await confirmBox(noJs).check();
    await deleteButton(noJs).click();
    await expectVisitorAtHome(noJs);
    await context.close();

    await expectAccountGone(page, user.email, user.password);
  });

  test("móvil 360 px: el diálogo cabe sin scroll horizontal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(ROUTES.profile);
    await deleteLink(page).click();
    const box = await dialog(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    await expect(deleteButton(page)).toBeInViewport();
  });
});

test("visitante: /profile/delete lleva al login", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/profile/delete");
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fprofile%2Fdelete/);
  await context.close();
});
