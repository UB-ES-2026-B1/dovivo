import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONTACT_GENERIC_ERROR,
  CONTACT_TOO_MANY_ERROR,
  EMPTY_CONTACT_VALUES,
} from "~/app/_lib/team-contact";
import { initialContactState } from "~/app/contact/form-state";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("~/trpc/server", () => ({ api: { contact: { send } } }));

const { sendContactMessage } = await import("./actions");

const typed = {
  name: " Ana ",
  email: "ana@example.com",
  subject: "Question",
  message: "How do I publish?",
};

function formWith(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

const initial = initialContactState(EMPTY_CONTACT_VALUES);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("sendContactMessage", () => {
  it("sends the trimmed message and shows the confirmation", async () => {
    send.mockResolvedValue({ id: "msg_1" });

    const state = await sendContactMessage(initial, formWith(typed));

    expect(send).toHaveBeenCalledWith({ ...typed, name: "Ana" });
    expect(state).toEqual({ values: typed, sent: true, version: 1 });
  });

  it("calls nothing when a field is wrong, and keeps what was typed", async () => {
    const values = { ...typed, email: "ana@" };

    const state = await sendContactMessage(initial, formWith(values));

    expect(send).not.toHaveBeenCalled();
    expect(state.values).toEqual(values);
    expect(state.fieldErrors).toHaveProperty("email");
    expect(state.sent).toBeUndefined();
  });

  it("asks to wait when there are too many messages, keeping the text", async () => {
    send.mockRejectedValue(new TRPCError({ code: "TOO_MANY_REQUESTS" }));

    const state = await sendContactMessage(initial, formWith(typed));

    expect(state).toEqual({
      values: typed,
      formError: CONTACT_TOO_MANY_ERROR,
      version: 1,
    });
  });

  it("shows a generic error and doesn't log the sender's details", async () => {
    send.mockRejectedValue(new Error("boom ana@example.com"));

    const state = await sendContactMessage(initial, formWith(typed));

    expect(state.formError).toBe(CONTACT_GENERIC_ERROR);
    expect(state.values).toEqual(typed);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "ana@example.com",
    );
  });

  it("'Send another message' empties the form but keeps name and email", async () => {
    const state = await sendContactMessage(
      { values: typed, sent: true, version: 3 },
      formWith({ intent: "again", name: typed.name, email: typed.email }),
    );

    expect(send).not.toHaveBeenCalled();
    expect(state).toEqual({
      values: {
        name: " Ana ",
        email: "ana@example.com",
        subject: "",
        message: "",
      },
      version: 4,
    });
  });

  it("raises the version on every answer, so the form shows the values again", async () => {
    const state = await sendContactMessage(
      { ...initial, version: 7 },
      formWith({ ...typed, message: "" }),
    );
    expect(state.version).toBe(8);
  });
});
