"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import type { PdfAnnotation } from "@/lib/pdf-annotations/model";
import type { PdfPerformanceNavigation } from "@/components/pdf/PdfDocumentViewer";

type PdfTranslationNamespace = "pieces" | "learning";

const PiecePdfDocumentViewer = dynamic(
  () =>
    import("@/components/pdf/PdfDocumentViewer").then(
      (module) => module.PdfDocumentViewer,
    ),
  {
    loading: () => <PdfViewerLoading />,
    ssr: false,
  },
);

const LearningPdfDocumentViewer = dynamic(
  () =>
    import("@/components/pdf/PdfDocumentViewer").then(
      (module) => module.PdfDocumentViewer,
    ),
  {
    loading: () => <PdfViewerLoading namespace="learning" />,
    ssr: false,
  },
);

export type PdfViewerFile = {
  id: string;
  signedUrl: string | null;
  title: string;
};

type PdfViewerProps = {
  files: PdfViewerFile[];
  namespace?: PdfTranslationNamespace;
  annotationContext?: PdfViewerAnnotationContext | null;
  performanceNavigation?: PdfPerformanceNavigation | null;
  recoverSource?: (fileId: string, explicitRetry?: boolean) => Promise<string>;
  retainDownloadedPdf?: (fileId: string, read: (maxBytes: number) => Promise<Blob | null>) => void;
};

export type PdfViewerAnnotationContext = Readonly<{
  canEditShared?: boolean;
  annotations: readonly PdfAnnotation[];
  apiBaseUrl: string | null;
  apiUrl?: string | null;
  organizationId: string;
  readOnly: boolean;
  userId: string;
}>;

export function PdfViewer({
  annotationContext = null,
  files,
  namespace = "pieces",
  performanceNavigation = null,
  recoverSource,
  retainDownloadedPdf,
}: PdfViewerProps) {
  const t = useTranslations(namespace);
  const PdfDocumentViewer =
    namespace === "learning" ? LearningPdfDocumentViewer : PiecePdfDocumentViewer;
  const availableFiles = useMemo(
    () => files.filter((file) => file.signedUrl),
    [files],
  );
  const [activeFileId, setActiveFileId] = useState(
    availableFiles[0]?.id ?? files[0]?.id ?? "",
  );
  const activeFile =
    availableFiles.find((file) => file.id === activeFileId) ??
    availableFiles[0] ??
    null;
  const activeAnnotationContext = useMemo(() => {
    if (!annotationContext || !activeFile) return null;
    return {
      canEditShared: annotationContext.canEditShared,
      apiUrl: annotationContext.apiUrl ?? (annotationContext.apiBaseUrl
        ? `${annotationContext.apiBaseUrl}/${activeFile.id}`
        : null),
      initialAnnotations: annotationContext.annotations.filter(
        (annotation) => annotation.pieceFileId === activeFile.id,
      ),
      organizationId: annotationContext.organizationId,
      readOnly: annotationContext.readOnly,
      userId: annotationContext.userId,
    };
  }, [activeFile, annotationContext]);

  if (!activeFile?.signedUrl) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        {t("fileCannotPreview")}
      </p>
    );
  }

  return (
    <section
      className={performanceNavigation
        ? "relative flex h-full min-h-0 w-full flex-col"
        : "space-y-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4"}
    >
      {availableFiles.length > 1 ? (
        <div
          aria-label={t("selectPdf")}
          className="flex gap-2 overflow-x-auto pb-1"
          role="listbox"
        >
          {availableFiles.map((file) => (
            <button
              aria-selected={file.id === activeFile.id}
              className={`min-h-11 shrink-0 rounded-lg border px-3 text-sm font-semibold ${
                file.id === activeFile.id
                  ? "border-teal-700 bg-teal-700 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
              key={file.id}
              onClick={() => setActiveFileId(file.id)}
              role="option"
              type="button"
            >
              {file.title}
            </button>
          ))}
        </div>
      ) : null}

      <PdfDocumentViewer
        annotationContext={activeAnnotationContext}
        file={{
          id: activeFile.id,
          signedUrl: activeFile.signedUrl,
          title: activeFile.title,
        }}
        key={activeFile.id}
        namespace={namespace}
        performanceNavigation={performanceNavigation}
        recoverSource={recoverSource}
        retainDownloadedPdf={retainDownloadedPdf}
      />
    </section>
  );
}

function PdfViewerLoading({
  namespace = "pieces",
}: {
  namespace?: PdfTranslationNamespace;
}) {
  const t = useTranslations(namespace);

  return (
    <div
      className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm font-medium text-slate-600"
      role="status"
    >
      {t("pdfLoading")}
    </div>
  );
}
