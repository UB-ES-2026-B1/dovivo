import { type Metadata } from "next";
import Link from "next/link";

import { CHATS_PATH } from "~/app/_lib/chat-text";

export const metadata: Metadata = { title: "Chat not found" };

/**
 * 404 for a chat that doesn't exist or belongs to other users (US-22.F2). It doesn't say which
 * one, as the API, so nobody can find out whether a chat exists.
 */
export default function ChatNotFound() {
  return (
    <main className="container mx-auto max-w-xl px-4 py-16 text-center">
      <p className="text-5xl" aria-hidden="true">
        💬
      </p>
      <h1 className="mt-4 text-2xl font-bold sm:text-3xl">
        We couldn&apos;t find this chat
      </h1>
      <p className="mt-3 text-slate-600">
        The link may be wrong, or the chat may not be one of yours.
      </p>
      <div className="mt-8 flex justify-center">
        <Link
          href={CHATS_PATH}
          className="rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800"
        >
          Go to my chats
        </Link>
      </div>
    </main>
  );
}
