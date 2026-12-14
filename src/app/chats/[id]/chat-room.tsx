"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  CHAT_POLL_INTERVAL_MS,
  CHATS_PATH,
  chatAvailabilityLabel,
  chatHref,
  checkReply,
  chronologicalMessages,
  displayName,
  loginToChatHref,
  markReadBoundary,
  messageTime,
  replyFailure,
} from "~/app/_lib/chat-text";
import { charactersLeft } from "~/app/_lib/contact-form";
import {
  AvailabilityBadge,
  ListingThumbnail,
  ParticipantAvatar,
} from "~/app/chats/chat-visuals";
import { MESSAGE_MAX_LENGTH } from "~/lib/validators/conversation";
import { api, type RouterOutputs } from "~/trpc/react";

type MessagesPage = RouterOutputs["conversation"]["messages"];
type Message = MessagesPage["items"][number];

/** How close to the end (px) still counts as "reading the latest", so new messages scroll into view. */
const NEAR_BOTTOM_PX = 80;

function subscribeToVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** Whether the tab is on screen. On the server it counts as hidden, so nothing is marked there. */
function useTabVisible(): boolean {
  return useSyncExternalStore(
    subscribeToVisibility,
    () => document.visibilityState === "visible",
    () => false,
  );
}

/**
 * The chat itself (US-22.F2): header with the listing and the other person, the messages and the
 * reply form. The latest page comes from the server; from then on it polls every few seconds while
 * the tab is visible (ADR 0003) and loads older pages on demand. Once received messages are on
 * screen it marks them as read up to the newest one shown (docs/api.md, `markRead`).
 */
export function ChatRoom({
  conversationId,
  userId,
  initialPage,
}: {
  conversationId: string;
  userId: string;
  initialPage: MessagesPage;
}) {
  const utils = api.useUtils();
  const visible = useTabVisible();

  // Only the latest page is polled (ADR 0003). Polling the infinite query would ask again for
  // every page loaded with "Load earlier messages" each time.
  const latest = api.conversation.messages.useQuery(
    { conversationId },
    {
      initialData: initialPage,
      // Polling only while the tab is visible: React Query pauses it in the background.
      refetchInterval: CHAT_POLL_INTERVAL_MS,
      refetchOnWindowFocus: "always",
    },
  );
  // Older pages: loaded on demand and not refetched, since old messages don't change much.
  const query = api.conversation.messages.useInfiniteQuery(
    { conversationId },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      initialData: { pages: [initialPage], pageParams: [undefined] },
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );

  // The polled page goes first (newest), so its copy of a repeated message wins (e.g. "Seen").
  const conversation = latest.data.conversation;
  const messages = chronologicalMessages([latest.data, ...query.data.pages]);
  const gone = latest.error?.data?.code === "NOT_FOUND";

  // --- Mark as read --------------------------------------------------------------------------
  const lastMarked = useRef<string | null>(null);
  const markRead = api.conversation.markRead.useMutation({
    onSuccess: ({ count }) => {
      if (count > 0) void utils.conversation.list.invalidate();
    },
    onError: () => {
      // Try again with the next poll.
      lastMarked.current = null;
    },
  });
  const boundary = markReadBoundary(messages, userId);
  const { mutate: mark } = markRead;

  useEffect(() => {
    if (!visible || !boundary || lastMarked.current === boundary) return;
    lastMarked.current = boundary;
    mark({ conversationId, upToMessageId: boundary });
  }, [visible, boundary, conversationId, mark]);

  // --- Scroll --------------------------------------------------------------------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const previous = useRef<{
    oldest?: string;
    newest?: string;
    height: number;
  } | null>(null);
  const oldest = messages[0]?.id;
  const newest = messages.at(-1);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const before = previous.current;
    if (!before) {
      // First render: start at the latest message.
      el.scrollTop = el.scrollHeight;
    } else if (oldest !== before.oldest && newest?.id === before.newest) {
      // Older messages were added above: keep the ones being read in place.
      el.scrollTop += el.scrollHeight - before.height;
    } else if (
      newest?.id !== before.newest &&
      (nearBottom.current || newest?.senderId === userId)
    ) {
      // A new message: follow it if the user was at the end or sent it.
      el.scrollTop = el.scrollHeight;
    }
    previous.current = {
      oldest,
      newest: newest?.id,
      height: el.scrollHeight,
    };
  }, [oldest, newest, userId]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    nearBottom.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
  }

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={CHATS_PATH}
        className="self-start text-sm font-medium text-emerald-700 underline-offset-4 hover:underline"
      >
        ← My chats
      </Link>

      <ChatHeader conversation={conversation} />

      {gone && (
        <p
          role="alert"
          className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          This chat isn&apos;t available any more.
        </p>
      )}

      <section
        aria-label="Messages"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
      >
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          role="log"
          aria-live="polite"
          className="h-[55vh] min-h-64 overflow-y-auto px-3 py-4 sm:px-4"
        >
          {query.hasNextPage && (
            <div className="mb-4 flex justify-center">
              <button
                type="button"
                onClick={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
                className="rounded-full border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:border-emerald-700 hover:text-emerald-700 disabled:cursor-wait disabled:opacity-60"
              >
                {query.isFetchingNextPage
                  ? "Loading…"
                  : "Load earlier messages"}
              </button>
            </div>
          )}
          {query.isFetchNextPageError && (
            <p role="alert" className="mb-4 text-center text-sm text-red-700">
              We couldn&apos;t load earlier messages. Please try again.
            </p>
          )}

          {messages.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No messages yet.
            </p>
          ) : (
            <ol className="space-y-3">
              {messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  own={message.senderId === userId}
                />
              ))}
            </ol>
          )}
        </div>
      </section>

      <ReplyForm
        conversationId={conversationId}
        disabled={gone}
        onSent={() => {
          nearBottom.current = true;
          void latest.refetch();
          void utils.conversation.list.invalidate();
        }}
      />
    </div>
  );
}

function ChatHeader({
  conversation,
}: {
  conversation: MessagesPage["conversation"];
}) {
  const { property, otherParticipant } = conversation;
  const badge = chatAvailabilityLabel(property.availability);
  // An unavailable listing answers 404, so it isn't a link (docs/api.md).
  const canOpen = property.availability !== "UNAVAILABLE";
  const name = displayName(otherParticipant.name);

  return (
    <header className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:gap-4 sm:p-4">
      <ListingThumbnail
        cover={property.cover}
        dimmed={!canOpen}
        className="size-14 sm:h-16 sm:w-24"
      />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-lg font-bold sm:text-xl">
          {canOpen ? (
            <Link
              href={`/properties/${property.id}`}
              className="hover:text-emerald-700 hover:underline"
              title={property.title}
            >
              {property.title}
            </Link>
          ) : (
            <span title={property.title}>{property.title}</span>
          )}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <ParticipantAvatar
            name={otherParticipant.name}
            image={otherParticipant.image}
            size="sm"
          />
          <span className="truncate">
            <span className="sr-only">Chat with </span>
            {name}
          </span>
          {badge && <AvailabilityBadge label={badge} />}
        </div>
      </div>
    </header>
  );
}

function MessageBubble({ message, own }: { message: Message; own: boolean }) {
  return (
    <li className={`flex ${own ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-3 py-2 sm:max-w-[75%] ${
          own
            ? "rounded-br-sm bg-emerald-700 text-white"
            : "rounded-bl-sm bg-slate-100 text-slate-900"
        }`}
      >
        <p className="sr-only">{own ? "You:" : "Them:"}</p>
        <p className="break-words whitespace-pre-wrap">{message.body}</p>
        <p
          className={`mt-1 text-right text-xs ${own ? "text-emerald-100" : "text-slate-500"}`}
        >
          <time dateTime={message.createdAt.toISOString()}>
            {messageTime(message.createdAt)}
          </time>
          {own && message.readAt && <span> · Seen</span>}
        </p>
      </div>
    </li>
  );
}

function ReplyForm({
  conversationId,
  disabled,
  onSent,
}: {
  conversationId: string;
  disabled: boolean;
  onSent: () => void;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const reply = api.conversation.reply.useMutation({
    onSuccess: () => {
      setBody("");
      onSent();
      // The field stays enabled while sending (readOnly), so it can take the focus here.
      textareaRef.current?.focus();
    },
    onError: (error) => {
      // The typed text stays in the field, so the user can try again.
      const failure = replyFailure(error);
      if (failure.kind === "login") {
        router.push(loginToChatHref(chatHref(conversationId)));
      } else if (failure.kind === "field") {
        setFieldError(failure.message);
        textareaRef.current?.focus();
      } else {
        setFormError(failure.message);
      }
    },
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const error = checkReply(body);
    setFieldError(error);
    if (error) {
      textareaRef.current?.focus();
      return;
    }
    reply.mutate({ conversationId, body });
  }

  const left = charactersLeft(body);
  const errorId = "reply-error";
  const counterId = "reply-counter";
  const busy = reply.isPending;

  return (
    <form
      // Without JS, POST keeps the message out of the URL.
      method="post"
      onSubmit={handleSubmit}
      noValidate
      aria-label="Reply"
      className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4"
    >
      <label htmlFor="reply-message" className="block text-sm font-medium">
        Your reply
      </label>
      <textarea
        ref={textareaRef}
        id="reply-message"
        name="body"
        rows={3}
        // A bit over the limit, so pasting a long text shows the error instead of cutting it.
        maxLength={MESSAGE_MAX_LENGTH + 100}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          if (fieldError) setFieldError(null);
        }}
        // readOnly, not disabled, while sending: a disabled field can't take the focus back.
        readOnly={busy}
        disabled={disabled}
        placeholder="Write a message…"
        aria-invalid={!!fieldError}
        aria-describedby={fieldError ? `${errorId} ${counterId}` : counterId}
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50 aria-invalid:border-red-500"
      />
      {fieldError && (
        <p id={errorId} className="mt-1 text-sm text-red-600">
          {fieldError}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p
          id={counterId}
          className={`text-xs ${left < 0 ? "text-red-600" : "text-slate-500"}`}
        >
          {left < 0
            ? `${-left} characters over the limit`
            : `${left} characters left`}
        </p>
        <button
          type="submit"
          disabled={busy || disabled}
          className="rounded-full bg-emerald-700 px-5 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {busy ? "Sending…" : "Send"}
        </button>
      </div>

      {formError && (
        <p role="alert" className="mt-3 text-sm break-words text-red-600">
          {formError}
        </p>
      )}
    </form>
  );
}
