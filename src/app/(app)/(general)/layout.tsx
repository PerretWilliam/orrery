import { Suspense } from "react";
import { AdminLink } from "@/features/settings/components/admin-link";
import { SettingsFrame } from "@/features/settings/components/settings-frame";

// The general settings keep their title and links from one section to the next: only the section is waited for.
export default function GeneralSettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SettingsFrame
      adminLink={
        <Suspense fallback={null}>
          <AdminLink />
        </Suspense>
      }
    >
      {children}
    </SettingsFrame>
  );
}
