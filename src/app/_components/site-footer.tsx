import Link from "next/link";

/**
 * Footer on every page, with the link to write to the dovivo team (US-25.F1). With the help
 * button (signed in), it has extra room at the bottom so the button never covers its links.
 */
export function SiteFooter({
  roomForHelpButton,
}: {
  roomForHelpButton: boolean;
}) {
  return (
    <footer
      className={`mt-12 border-t border-slate-200 bg-white ${roomForHelpButton ? "pb-20" : ""}`}
    >
      <div className="container mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-slate-600">
        <p>© {new Date().getFullYear()} dovivo</p>
        <nav aria-label="Footer">
          <Link
            href="/contact"
            className="font-medium text-slate-700 hover:text-emerald-700"
          >
            Contact us
          </Link>
        </nav>
      </div>
    </footer>
  );
}
