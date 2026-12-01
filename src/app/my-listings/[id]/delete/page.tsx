import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { deleteListingHref, MY_LISTINGS_PATH } from "~/app/_lib/my-listings";
import {
  DeleteListingForm,
  DeleteListingWarning,
} from "~/app/my-listings/delete-listing-form";
import { getOwnListing } from "~/app/my-listings/own-listing";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Delete listing" };

type Props = { params: Promise<{ id: string }> };

/**
 * Confirm a delete (US-19.F2). "Delete" usually opens this in a dialog; this page is what opens
 * without JavaScript, or in a new tab. Only the owner: otherwise the 404.
 */
export default async function DeleteListingPage({ params }: Props) {
  const { id } = await params;
  const session = await auth();
  if (!session) {
    redirect(`/login?callbackUrl=${encodeURIComponent(deleteListingHref(id))}`);
  }

  const property = await getOwnListing(id, session.user.id);

  return (
    <main className="container mx-auto max-w-lg px-4 py-10">
      <h1 className="text-3xl font-bold">Delete this listing?</h1>
      <div className="mt-4">
        <DeleteListingWarning title={property.title} />
      </div>
      <div className="mt-8">
        <DeleteListingForm
          propertyId={property.id}
          cancel={
            <Link
              href={MY_LISTINGS_PATH}
              className="rounded-full border border-slate-300 px-5 py-2 text-center font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Link>
          }
        />
      </div>
    </main>
  );
}
