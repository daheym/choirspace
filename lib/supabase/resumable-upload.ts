"use client";

import { transferPercent } from "@/lib/supabase/upload-progress";
import * as tus from "tus-js-client";
import { assertClientMutationAllowedAction } from "@/lib/actions/write-freeze";
import { createClient } from "@/lib/supabase/client";
import { getSupabaseConfig } from "@/lib/supabase/config";
import {
  buildManagedUploadFingerprint,
  selectManagedPreviousUpload,
  type ManagedStorageBucket,
} from "@/lib/supabase/managed-storage";
import { storageUploadContentType } from "@/lib/supabase/storage-upload-content-type";
import type { StorageResourceKind } from "@/types/database";

const tusChunkBytes = 6 * 1024 * 1024;

export async function uploadToSupabaseBucket({
  bucket,
  declaredFileType,
  file,
  onProgress,
  reservationToken,
  resourceKind,
  storagePath,
}: {
  bucket: ManagedStorageBucket;
  declaredFileType?: string;
  file: File;
  onProgress?: (progress: number) => void;
  reservationToken: string;
  resourceKind: StorageResourceKind;
  storagePath: string;
}) {
  await assertClientMutationAllowedAction();
  const supabase = createClient();
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session) {
    throw new Error("Your session expired. Please sign in again.");
  }

  await new Promise<void>((resolve, reject) => {
    const endpoint = getResumableUploadEndpoint();
    const upload = new tus.Upload(file, {
      endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${session.access_token}`,
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: {
        bucketName: bucket,
        objectName: storagePath,
        resourceKind,
        contentType: storageUploadContentType({
          browserMimeType: file.type,
          declaredFileType,
          fileName: file.name,
          resourceKind,
        }),
        cacheControl: "3600",
      },
      fingerprint: (targetFile, options) => buildManagedUploadFingerprint({
        bucket,
        endpoint: options.endpoint ?? endpoint,
        file: targetFile,
        objectName: storagePath,
        reservationToken,
        resourceKind,
      }),
      chunkSize: tusChunkBytes,
      onError: (uploadError) => {
        void clearManagedResumeRecords(upload).finally(() => reject(uploadError));
      },
      onProgress: (bytesUploaded, bytesTotal) => {
        onProgress?.(transferPercent(bytesUploaded, bytesTotal));
      },
      onSuccess: () => resolve(),
    });

    upload
      .findPreviousUploads()
      .then((previousUploads) => {
        const previousUpload = selectManagedPreviousUpload(previousUploads, {
          bucket,
          objectName: storagePath,
          resourceKind,
        });
        if (previousUpload) {
          upload.resumeFromPreviousUpload(previousUpload);
        }

        upload.start();
      })
      .catch(reject);
  });
}

export async function removeUploadedPaths(bucket: string, storagePaths: string[]) {
  if (storagePaths.length === 0) {
    return;
  }

  await assertClientMutationAllowedAction();
  const supabase = createClient();
  const { error } = await supabase.storage.from(bucket).remove(storagePaths);

  if (error) {
    throw new Error(error.message);
  }
}

export async function clearManagedResumeRecordsForTarget({
  bucket,
  objectName,
  resourceKind,
}: Readonly<{
  bucket: ManagedStorageBucket;
  objectName: string;
  resourceKind: StorageResourceKind;
}>) {
  try {
    const urlStorage = tus.defaultOptions.urlStorage;
    const previousUploads = await urlStorage.findAllUploads();
    const matches = previousUploads.filter(({ metadata }) =>
      metadata.bucketName === bucket
      && metadata.objectName === objectName
      && metadata.resourceKind === resourceKind
    );
    await Promise.all(matches.map(({ urlStorageKey }) =>
      urlStorage.removeUpload(urlStorageKey)
    ));
  } catch {
    // Resume-record cleanup is best effort and must not mask durable DB cleanup.
  }
}

async function clearManagedResumeRecords(upload: tus.Upload) {
  const previousUploads = await upload.findPreviousUploads();
  const urlStorage = upload.options.urlStorage ?? tus.defaultOptions.urlStorage;
  await Promise.all(
    previousUploads.map(({ urlStorageKey }) =>
      urlStorage.removeUpload(urlStorageKey)
    ),
  );
}

function getResumableUploadEndpoint() {
  const { url } = getSupabaseConfig();
  const projectUrl = new URL(url);
  const [projectId, ...hostParts] = projectUrl.hostname.split(".");

  if (hostParts.join(".") === "supabase.co") {
    return `${projectUrl.protocol}//${projectId}.storage.supabase.co/storage/v1/upload/resumable`;
  }

  return `${projectUrl.origin}/storage/v1/upload/resumable`;
}
