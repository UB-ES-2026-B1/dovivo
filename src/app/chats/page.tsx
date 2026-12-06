import { type Metadata } from "next";
import { redirect } from "next/navigation";

import { CHATS_PATH, loginToChatHref } from "~/app/_lib/chat-text";
import { ChatList } from "~/app/chats/chat-list";
import { auth } from "~/server/auth";
import { api, HydrateClient } from "~/trpc/server";

export const metadata: Metadata = { title: "My chats" };

/**
 * "My chats" (US-22.F1): the signed-in user's conversations, as the interested user or as the
 * advertiser, latest activity first. Private: without a session it goes to the login and comes
 * back here. As in "My favourites", the first page is awaited (no <Suspense>), so the list is in
 * the HTML.
 */
export default async function ChatsPage() {
  const session = await auth();
  if (!session) redirect(loginToChatHref(CHATS_PATH));

  await api.conversation.list.prefetchInfinite({});

  return (
    <HydrateClient>
      <main className="container mx-auto max-w-3xl px-4 py-10">
        <h1 className="mb-6 text-3xl font-bold">My chats</h1>
        <ChatList userId={session.user.id} />
      </main>
    </HydrateClient>
  );
}
