import { Suspense } from "react";
import { SecretsContent } from "@/features/secrets/components/secrets-content";
import { ProjectSettingsLoading } from "@/features/repos/components/known-loading";

export default function SecretsPage(props: { params: Promise<{ owner: string; repo: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  return (
    <Suspense fallback={<ProjectSettingsLoading section="Secrets" />}>
      <SecretsContent {...props} />
    </Suspense>
  );
}
