import { Suspense } from "react";
import { SettingsContent } from "@/features/project-settings/components/settings-content";
import { ProjectSettingsLoading } from "@/features/repos/components/known-loading";

export default function SettingsPage(props: { params: Promise<{ owner: string; repo: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  return (
    <Suspense fallback={<ProjectSettingsLoading section="ProjectSettings" />}>
      <SettingsContent {...props} />
    </Suspense>
  );
}
