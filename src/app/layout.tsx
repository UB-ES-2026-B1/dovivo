import "~/styles/globals.css";

import { type Metadata } from "next";
import { Geist } from "next/font/google";

import { AssistantWidget } from "~/app/_components/assistant-widget";
import { SessionGuard } from "~/app/_components/session-guard";
import { SiteFooter } from "~/app/_components/site-footer";
import { SiteHeader } from "~/app/_components/site-header";
import { auth } from "~/server/auth";
import { TRPCReactProvider } from "~/trpc/react";

export const metadata: Metadata = {
  title: { default: "dovivo", template: "%s · dovivo" },
  description: "Find, rent, buy and publish homes.",
  icons: [{ rel: "icon", url: "/favicon.ico" }],
};

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();

  return (
    <html lang="en" className={`${geist.variable}`}>
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        <TRPCReactProvider>
          <SessionGuard signedIn={!!session} />
          <SiteHeader />
          {/* `flex-1` keeps the footer at the bottom of the screen on short pages. */}
          <div className="flex-1">{children}</div>
          {/* With the help button (signed in), the footer leaves room so it never covers anything. */}
          <SiteFooter roomForHelpButton={!!session} />
          {/* Help chatbot (US-24.F1): signed-in users only, as `assistant.chat` requires. */}
          {session && <AssistantWidget />}
        </TRPCReactProvider>
      </body>
    </html>
  );
}
