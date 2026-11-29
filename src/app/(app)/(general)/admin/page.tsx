import { Suspense } from "react";
import { AdminContent } from "@/features/admin-settings/components/admin-content";
import { CardsLoading } from "@/features/repos/components/skeletons";

export default function AdminPage(props: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  // Nothing of the page is named before the admin check: anyone else gets a plain 404.
  return (
    <Suspense fallback={<CardsLoading section heading={null} cards={[null, null, null]} />}>
      <AdminContent {...props} />
    </Suspense>
  );
}
