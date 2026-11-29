import { Suspense } from "react";
import { AppearanceContent } from "@/features/settings/components/appearance-content";
import { AppearanceView } from "@/features/settings/components/appearance-view";

export default function SettingsPage() {
  // Nothing on this section is read from anywhere: it is shown while the session is checked.
  return (
    <Suspense fallback={<AppearanceView />}>
      <AppearanceContent />
    </Suspense>
  );
}
