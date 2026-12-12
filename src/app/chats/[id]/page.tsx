import { TRPCError } from "@trpc/server";
import { type Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { chatHref, loginToChatHref } from "~/app/_lib/chat-text";
import { ChatRoom } from "~/app/chats/[id]/chat-room";
import { auth } from "~/server/auth";
import { api } from "~/trpc/server";

type Props = { params: Promise<{ id: string }> };

/**
 * Loads the latest page of the chat once per request (page and metadata). A missing chat and
 * someone else's both answer NOT_FOUND, and a malformed id BAD_REQUEST: both show the 404.
 */
const getLatestMessages = cache(async (conversationId: string) => {
  try {
    return await api.conversation.messages({ conversationId });
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")
    ) {
      notFound();
    }
    throw error;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const session = await auth();
  if (!session) return { title: "Chat" };
  const { conversation } = await getLatestMessages(id);
  return { title: `Chat · ${conversation.property.title}` };
}

/**
 * One chat (US-22.F2): the messages with the other person, and the form to answer. Only the two
 * participants can open it; without a session it goes to the login and comes back here. The latest
 * page is loaded here, so a chat that doesn't exist or isn't yours answers with the 404 status.
 */
export default async function ChatPage({ params }: Props) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect(loginToChatHref(chatHref(id)));

  const latest = await getLatestMessages(id);

  return (
    <main className="container mx-auto max-w-3xl px-4 py-6 sm:py-10">
      <ChatRoom
        conversationId={latest.conversation.id}
        userId={session.user.id}
        initialPage={latest}
      />
    </main>
  );
}
