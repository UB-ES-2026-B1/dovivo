import { displayName, initial } from "~/app/_lib/chat-text";

/**
 * Small pictures shared by the inbox and the chat page (US-22.F1 / F2). No "use client": they
 * render in both server and client components.
 */

/** The other person's picture, or their initial when they have none. Decorative: the name is next to it. */
export function ParticipantAvatar({
  name,
  image,
  size = "md",
}: {
  name: string | null;
  image: string | null;
  size?: "sm" | "md";
}) {
  const sizeClass = size === "sm" ? "size-8 text-sm" : "size-10 text-base";
  if (image) {
    return (
      // Avatars come from the sign-in provider's host, which isn't in `images.remotePatterns`.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        className={`${sizeClass} shrink-0 rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      title={displayName(name)}
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full bg-emerald-100 font-semibold text-emerald-800`}
    >
      {initial(name)}
    </span>
  );
}

/** Cover of the listing the chat is about, greyed out when the listing is gone. */
export function ListingThumbnail({
  cover,
  dimmed,
  className,
}: {
  cover: {
    url: string;
    thumbnailUrl: string | null;
    alt: string | null;
  } | null;
  dimmed: boolean;
  className: string;
}) {
  return (
    <div
      className={`${className} shrink-0 overflow-hidden rounded-lg bg-slate-200`}
    >
      {cover ? (
        // Same as the listing cards: the photo host may not be in `images.remotePatterns`.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cover.thumbnailUrl ?? cover.url}
          alt=""
          loading="lazy"
          className={`h-full w-full object-cover ${dimmed ? "opacity-50 grayscale" : ""}`}
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-full w-full items-center justify-center text-xl"
        >
          🏠
        </span>
      )}
    </div>
  );
}

/** Grey pill for "Reserved", "Closed" or "No longer available". */
export function AvailabilityBadge({ label }: { label: string }) {
  return (
    <span className="inline-block rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-slate-700">
      {label}
    </span>
  );
}
