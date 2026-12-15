export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    process.env.NODE_ENV !== "test"
  ) {
    const { getAppUrl, getEmailSender } =
      await import("~/server/services/email");
    const sender = getEmailSender();
    if (!sender) return;

    const { db } = await import("~/server/db");
    const { runSavedSearchAlerts } =
      await import("~/server/services/saved-search-alerts");
    // Next can register again on hot reload. Keep a single timer per Node process.
    const state = globalThis as typeof globalThis & {
      savedSearchAlertTimer?: NodeJS.Timeout;
    };
    if (state.savedSearchAlertTimer) return;

    let afterId: string | undefined;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        afterId = await runSavedSearchAlerts(db, sender, getAppUrl(), afterId);
      } catch {
        console.warn("[savedSearch] Could not load alerts; will retry");
      } finally {
        running = false;
      }
    };
    state.savedSearchAlertTimer = setInterval(() => void tick(), 60_000);
    state.savedSearchAlertTimer.unref();
  }
}
