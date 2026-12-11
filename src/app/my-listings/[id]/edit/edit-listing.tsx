"use client";

import { useState } from "react";

import { type PropertyFormValues } from "~/app/_lib/property-form";
import { EditListingForm } from "~/app/my-listings/[id]/edit/edit-listing-form";
import { PhotosStep } from "~/app/publish/[id]/photos/photos-step";
import { type GalleryPhoto } from "~/app/publish/[id]/photos/photo-gallery-editor";

/**
 * The two parts of the edit page (US-19.F2): the details form and the photos. They share whether
 * the photos are busy, so "Save changes" waits for an upload instead of cutting it with its
 * redirect.
 */
export function EditListing({
  propertyId,
  initialValues,
  initialPhotos,
}: {
  propertyId: string;
  initialValues: PropertyFormValues;
  initialPhotos: GalleryPhoto[];
}) {
  const [photosBusy, setPhotosBusy] = useState(false);

  return (
    <>
      <EditListingForm
        propertyId={propertyId}
        initialValues={initialValues}
        photosBusy={photosBusy}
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
          propertyId={propertyId}
          initialPhotos={initialPhotos}
          showPublish={false}
          onBusyChange={setPhotosBusy}
        />
      </section>
    </>
  );
}
