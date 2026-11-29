import { Suspense } from "react";
import { ProjectContent } from "@/features/repos/components/project-content";
import { ProjectLoading } from "@/features/repos/components/known-loading";

export default function ProjectPage({ params }: { params: Promise<{ owner: string; repo: string; page?: string[] }> }) {
  return (
    <Suspense fallback={<ProjectLoading />}>
      <ProjectContent params={params} />
    </Suspense>
  );
}
