"use client";

import Link from "next/link";

import {
  chatAvailabilityLabel,
  chatHref,
  displayName,
  inboxDate,
  lastMessagePreview,
  unreadBadge,
  unreadLabel,
} from "~/app/_lib/chat-text";
import {
  AvailabilityBadge,
  ListingThumbnail,
  ParticipantAvatar,
} from "~/app/chats/chat-visuals";
import { api, type RouterOutputs } from "~/trpc/react";

type Chat = RouterOutputs["conversation"]["list"]["items"][number];

/**
 * The inbox with "Load more" (US-22.F1). The first page comes prefetched from the server. It asks
 * again whenever the tab gets the focus back: a chat with a new message moves to the top and may
 * have been skipped by the cursor of the pages already loaded (docs/api.md).
 */
export function ChatList({ userId }: { userId: string }) {
  const [data, query] = api.conversation.list.useSuspenseInfiniteQuery(
    {},
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      refetchOnWindowFocus: "always",
    },
  );

  const chats = data.pages.flatMap((page) => page.items);

  if (chats.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
        <p>You don&apos;t have any chats yet.</p>
        <p className="mt-2">
          Send a message from a listing and the conversation will show up here.{" "}
          <Link
            href="/"
            className="font-medium text-emerald-700 underline-offset-4 hover:underline"
          >
            Browse homes
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {chats.map((chat) => (
          <li key={chat.id}>
            <ChatRow chat={chat} userId={userId} />
          </li>
        ))}
      </ul>

      {query.isFetchNextPageError && (
        <p role="alert" className="text-center text-sm text-red-700">
          We couldn&apos;t load more chats. Please try again.
        </p>
      )}

      {query.hasNextPage && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
            className="rounded-full border border-slate-300 bg-white px-6 py-2 font-medium text-slate-700 hover:border-emerald-700 hover:text-emerald-700 disabled:cursor-wait disabled:opacity-60"
          >
            {query.isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}

function ChatRow({ chat, userId }: { chat: Chat; userId: string }) {
  const { property, otherParticipant, unreadCount } = chat;
  const badge = chatAvailabilityLabel(property.availability);
  const name = displayName(otherParticipant.name);
  const unread = unreadCount > 0;

  return (
    <Link
      href={chatHref(chat.id)}
      className="flex gap-3 p-4 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none sm:gap-4"
    >
      <ListingThumbnail
        cover={property.cover}
        dimmed={property.availability === "UNAVAILABLE"}
        className="size-16 sm:h-16 sm:w-24"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate font-semibold" title={property.title}>
            {property.title}
          </p>
          {chat.lastMessageAt && (
            <time
              dateTime={chat.lastMessageAt.toISOString()}
              className={`shrink-0 text-xs ${unread ? "font-semibold text-emerald-700" : "text-slate-500"}`}
            >
              {inboxDate(chat.lastMessageAt)}
            </time>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <ParticipantAvatar
            name={otherParticipant.name}
            image={otherParticipant.image}
            size="sm"
          />
          <span className="truncate">{name}</span>
          {badge && <AvailabilityBadge label={badge} />}
        </div>
        <div className="mt-1 flex items-center justify-between gap-3">
          <p
            className={`truncate text-sm ${unread ? "font-semibold text-slate-900" : "text-slate-500"}`}
          >
            {lastMessagePreview(chat.lastMessage, userId)}
          </p>
          {unread && (
            <span className="shrink-0 rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white">
              <span aria-hidden="true">{unreadBadge(unreadCount)}</span>
              <span className="sr-only">{unreadLabel(unreadCount)}</span>
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
