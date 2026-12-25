"use client";

import { resourceTypeMessageId } from "@/lib/admin/resource-type";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AdminActionMenu } from "@/components/AdminActionMenu";
import {
  DeleteLearningResourceForm,
} from "@/components/AdminForms";
import { AdminLearningResourceVisibilityForm } from "@/components/AdminLearningResourceVisibilityForm";
import {
  SortableAdminList,
  type SortableAdminItem,
} from "@/components/SortableAdminList";
import { T } from "@/components/T";
import { WorkspaceStatusChip } from "@/components/workspace/Workspace";
import { reorderScopedLearningResourcesAction } from "@/lib/actions/scoped-admin-mutations";
import { useScopedAdminOrganizationId } from "@/components/admin/ScopedAdminMutationProvider";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import type { LearningResource } from "@/types/database";

export function AdminLearningResourceList({
  resources,
}: {
  resources: LearningResource[];
}) {
  const ordering = useTranslations("admin.ordering");
  const organizationId = useScopedAdminOrganizationId();
  const categories = Array.from(
    new Set(resources.map((resource) => resource.category)),
  );

  return (
    <div className="space-y-6">
      {categories.map((category) => {
        const categoryResources = resources.filter(
          (resource) => resource.category === category,
        );
        const items: SortableAdminItem[] = categoryResources.map(
          (resource) => ({
            id: resource.id,
            label: resource.title,
            content: <LearningResourceRow resource={resource} />,
          }),
        );

        return (
          <section className="space-y-3" key={category}>
            <div className="flex items-end justify-between gap-3">
              <h2 className="text-xl font-semibold text-slate-950">
                {category === "Choir Practice" ? <T id="guidedPractice.types.exercise" /> : category}
              </h2>
              <span className="text-sm text-[var(--workspace-text-muted)]">
                {ordering("itemCount", { count: categoryResources.length })}
              </span>
            </div>
            {items.length === 1 ? (
              <div className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">{items[0].content}</div>
            ) : (
              <SortableAdminList
                cancelLabel={ordering("reset")}
                errorMessage={ordering("saveError")}
                instructions={ordering("categoryInstructions")}
                items={items}
                moveLabel={ordering("move")}
                onSave={(orderedIds) =>
                  reorderScopedLearningResourcesAction(
                    organizationId,
                    category,
                    orderedIds,
                  )
                }
                saveLabel={ordering("save")}
                savedMessage={ordering("saved")}
                savingLabel={ordering("saving")}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}

function LearningResourceRow({
  resource,
}: {
  resource: LearningResource;
}) {
  const organizationId = useScopedAdminOrganizationId();
  return (
    <article className="p-4 hover:bg-[var(--workspace-surface-muted)]">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-slate-950">{resource.title}</h3>
            <WorkspaceStatusChip
              tone={resource.is_visible ? "success" : "neutral"}
            >
              {resource.is_visible ? (
                <T id="common.visible" />
              ) : (
                <T id="common.hidden" />
              )}
            </WorkspaceStatusChip>
            {resource.is_first_step ? (
              <WorkspaceStatusChip tone="accent">
                <T id="admin.firstStep" />
              </WorkspaceStatusChip>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            <T id={resourceTypeMessageId(resource.resource_type)} />
          </p>
          <p className="mt-1 text-sm text-slate-500">
            <T
              id={`admin.difficulties.${resource.difficulty ?? "beginner"}`}
            />
            {resource.estimated_minutes
              ? ` - ${resource.estimated_minutes} min`
              : ""}
          </p>
        </div>

        <div className="flex items-start gap-2 sm:justify-end">
          <Link
            className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--workspace-accent)] px-4 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] hover:bg-[var(--workspace-accent-hover)]"
            href={buildOrganizationScopedPath(organizationId, [
              "admin",
              "learning",
              resource.slug,
            ])}
          >
            <T id="buttons.edit" />
          </Link>
          <AdminActionMenu>
            <div className="rounded-md px-3 py-2.5 hover:bg-[var(--workspace-surface-muted)]">
              <AdminLearningResourceVisibilityForm
                isVisible={resource.is_visible === true}
                resourceId={resource.id}
              />
            </div>
            <div className="mt-1 border-t border-[var(--workspace-border)] pt-1">
              <DeleteLearningResourceForm
                className="min-h-10 w-full rounded-md px-3 py-2.5 text-left text-sm font-semibold text-[var(--workspace-danger)] hover:bg-[var(--workspace-danger-soft)]"
                resource={resource}
              />
            </div>
          </AdminActionMenu>
        </div>
      </div>
    </article>
  );
}
