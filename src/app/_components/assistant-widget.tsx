"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import {
  assistantErrorMessage,
  canContinue,
  nextConversation,
  type AssistantListing,
  type ChatEntry,
} from "~/app/_lib/assistant-chat";
import { cardFeatures, cardLocation } from "~/app/_lib/listing-text";
import { formatPrice } from "~/lib/format";
import { api } from "~/trpc/react";

/**
 * Help chat with the dovivo assistant (US-24.F1), for signed-in users. A floating button opens a
 * panel on every page. The conversation lives only in this component (the server stores nothing)
 * and is sent whole on every message (`assistant.chat`, US-24.B1). It is kept while navigating,
 * because the root layout doesn't re-render on client navigation.
 */
export function AssistantWidget() {
  const [open, setOpen] = useState(false);
  // Larger panel, to read long answers and listings more comfortably.
  const [expanded, setExpanded] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The chat needs JavaScript: without it (or before hydration) the button would do nothing.
  const [hydrated, setHydrated] = useState(false);

  const panelId = useId();
  const titleId = useId();
  const inputId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const chat = api.assistant.chat.useMutation();
  const pending = chat.isPending;

  useEffect(() => setHydrated(true), []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [entries, pending]);

  function close() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  function send() {
    if (pending) return;
    const next = nextConversation(entries, draft);
    if (!next.ok) {
      setError(next.error);
      return;
    }
    const sent = draft;
    const question = next.messages[next.messages.length - 1]!;
    setError(null);
    setDraft("");
    setEntries((current) => [...current, question]);
    chat.mutate(
      { messages: next.messages },
      {
        onSuccess: ({ reply, suggestContact, listings }) => {
          setEntries((current) => [
            ...current,
            { role: "assistant", content: reply, suggestContact, listings },
          ]);
        },
        onError: (failure) => {
          // Take the question back out and return it to the box, so nothing typed is lost.
          setEntries((current) => current.slice(0, -1));
          setDraft(sent);
          setError(assistantErrorMessage(failure.data?.code, failure.message));
        },
      },
    );
  }

  function startOver() {
    setEntries([]);
    setError(null);
    inputRef.current?.focus();
  }

  const full = !canContinue(entries);

  if (!hydrated) return null;

  return (
    <div className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          id={panelId}
          aria-labelledby={titleId}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          className={`flex w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl ${
            expanded
              ? "h-[calc(100dvh-6rem)] sm:w-[40rem]"
              : "max-h-[min(32rem,calc(100dvh-6rem))] sm:w-96"
          }`}
        >
          <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 id={titleId} className="font-semibold">
                dovivo assistant
              </h2>
              <p className="text-xs text-slate-600">
                You&apos;re chatting with an AI. Its answers can be wrong.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                aria-pressed={expanded}
                className="rounded-full px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {expanded ? "Smaller" : "Expand"}
              </button>
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={startOver}
                  disabled={pending}
                  className="rounded-full px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  New chat
                </button>
              )}
              <button
                type="button"
                onClick={close}
                aria-label="Close the assistant"
                className="rounded-full px-2 py-1 text-lg leading-none text-slate-600 hover:bg-slate-100"
              >
                ×
              </button>
            </div>
          </header>

          <div
            role="log"
            aria-live="polite"
            aria-label="Conversation with the assistant"
            className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm"
          >
            {entries.length === 0 && (
              <p className="text-slate-600">
                Ask me how dovivo works: searching, favourites, publishing a
                listing, chats…
              </p>
            )}
            {entries.map((entry, index) =>
              entry.role === "user" ? (
                <p
                  key={index}
                  className="ml-8 rounded-2xl rounded-br-sm bg-emerald-700 px-3 py-2 break-words whitespace-pre-wrap text-white"
                >
                  <span className="sr-only">You: </span>
                  {entry.content}
                </p>
              ) : (
                <div
                  key={index}
                  className="mr-8 rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2"
                >
                  <p className="break-words whitespace-pre-wrap">
                    <span className="sr-only">Assistant: </span>
                    {entry.content}
                  </p>
                  {entry.listings && entry.listings.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {entry.listings.map((listing) => (
                        <li key={listing.id}>
                          <ListingLink listing={listing} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {entry.suggestContact && (
                    <Link
                      href="/contact"
                      className="mt-2 inline-block font-medium text-emerald-700 underline hover:text-emerald-800"
                    >
                      Contact the dovivo team
                    </Link>
                  )}
                </div>
              ),
            )}
            {pending && (
              <p className="mr-8 text-slate-500" role="status">
                The assistant is writing…
              </p>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            noValidate
            className="border-t border-slate-200 p-3"
          >
            {full ? (
              <p className="text-sm text-slate-700">
                This conversation is too long.{" "}
                <button
                  type="button"
                  onClick={startOver}
                  className="font-medium text-emerald-700 underline hover:text-emerald-800"
                >
                  Start a new one
                </button>
              </p>
            ) : (
              <>
                <label htmlFor={inputId} className="sr-only">
                  Message to the assistant
                </label>
                <div className="flex items-end gap-2">
                  <textarea
                    ref={inputRef}
                    id={inputId}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      // Enter sends, Shift+Enter adds a line.
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        send();
                      }
                    }}
                    rows={2}
                    maxLength={1000}
                    placeholder="Write your question…"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                    className="min-w-0 flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={pending}
                    className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    Send
                  </button>
                </div>
              </>
            )}
            {error && (
              <p
                id={`${inputId}-error`}
                role="alert"
                className="mt-2 text-sm text-red-600"
              >
                {error}
              </p>
            )}
          </form>
        </section>
      )}

      <button
        ref={toggleRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="rounded-full bg-emerald-700 px-5 py-3 font-medium text-white shadow-lg hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        {open ? "Close help" : "Need help?"}
      </button>
    </div>
  );
}

/** A listing found by the assistant: photo, price, title and location, linking to its page. */
function ListingLink({ listing }: { listing: AssistantListing }) {
  const features = cardFeatures(listing);
  return (
    <Link
      href={`/properties/${listing.id}`}
      className="flex gap-3 rounded-xl border border-slate-200 bg-white p-2 hover:border-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:outline-none"
    >
      <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
        {listing.cover && (
          // Same as the listing cards: no image host configured for next/image yet.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={listing.cover.thumbnailUrl ?? listing.cover.url}
            alt=""
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="min-w-0">
        <p className="font-bold text-slate-900">
          {formatPrice(listing.priceCents, {
            currency: listing.currency,
            listingType: listing.listingType,
          })}
        </p>
        <p className="truncate font-medium text-slate-800">{listing.title}</p>
        <p className="truncate text-xs text-slate-500">
          {[cardLocation(listing), ...features].join(" · ")}
        </p>
      </div>
    </Link>
  );
}
