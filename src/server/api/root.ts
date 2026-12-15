import { assistantRouter } from "~/server/api/routers/assistant";
import { authRouter } from "~/server/api/routers/auth";
import { contactRouter } from "~/server/api/routers/contact";
import { conversationRouter } from "~/server/api/routers/conversation";
import { favouriteRouter } from "~/server/api/routers/favourite";
import { preferenceRouter } from "~/server/api/routers/preference";
import { propertyRouter } from "~/server/api/routers/property";
import { savedSearchRouter } from "~/server/api/routers/saved-search";
import { userRouter } from "~/server/api/routers/user";
import { createCallerFactory, createTRPCRouter } from "~/server/api/trpc";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here.
 */
export const appRouter = createTRPCRouter({
  assistant: assistantRouter,
  auth: authRouter,
  contact: contactRouter,
  conversation: conversationRouter,
  favourite: favouriteRouter,
  preference: preferenceRouter,
  property: propertyRouter,
  savedSearch: savedSearchRouter,
  user: userRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;

/**
 * Create a server-side caller for the tRPC API.
 * @example
 * const trpc = createCaller(createContext);
 * const res = await trpc.property.list({});
 *       ^? { items: Property[], nextCursor?: string }
 */
export const createCaller = createCallerFactory(appRouter);
