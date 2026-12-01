import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { editListingHref, MY_LISTINGS_PATH } from "~/app/_lib/my-listings";
import { toPropertyFormValues } from "~/app/_lib/property-form";
import { EditListingForm } from "~/app/my-listings/[id]/edit/edit-listing-form";
import { getOwnListing } from "~/app/my-listings/own-listing";
import { PhotosStep } from "~/app/publish/[id]/photos/photos-step";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Edit listing" };

type Props = { params: Promise<{ id: string }> };

/**
 * Edit a listing (US-19.F2): every field of the publish form (US-17) prefilled, and the photos
 * (US-18). Only the owner, in any status: someone else's, a missing or a deleted listing shows
 * the 404. The status doesn't change here (selling or renting it is US-20).
 */
export default async function EditListingPage({ params }: Props) {
  const { id } = await params;
  const session = await auth();
  if (!session) {
    redirect(`/login?callbackUrl=${encodeURIComponent(editListingHref(id))}`);
  }

  const property = await getOwnListing(id, session.user.id);

  return (
    <main className="container mx-auto max-w-3xl px-4 py-10">
      <Link
        href={MY_LISTINGS_PATH}
        className="text-sm font-medium text-emerald-700 underline-offset-4 hover:underline"
      >
        ← My listings
      </Link>
      <h1 className="mt-2 text-3xl font-bold">Edit listing</h1>
      <p className="mt-2 text-slate-600">
        Change the details and save. Fields without &quot;(optional)&quot; are
        required, and emptying an optional field removes it from the listing.
      </p>
      {property.status === "DRAFT" && (
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This listing is a draft: only you can see it.{" "}
          <Link
            href={`/publish/${property.id}/photos`}
            className="font-medium underline underline-offset-4"
          >
            Finish and publish it
          </Link>
        </p>
      )}

      <EditListingForm
        propertyId={property.id}
        initialValues={toPropertyFormValues(property)}
      />

      <section
        aria-labelledby="edit-photos-heading"
        className="mt-12 border-t border-slate-200 pt-8"
      >
        <h2 id="edit-photos-heading" className="sr-only">
          Edit photos
        </h2>
        <p className="text-sm text-slate-600">
          Photo changes are saved straight away, without pressing &quot;Save
          changes&quot;.
        </p>
        <PhotosStep
          propertyId={property.id}
          initialPhotos={property.images}
          showPublish={false}
        />
      </section>
    </main>
  );
}
