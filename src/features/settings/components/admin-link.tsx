import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { getAdminSettings } from "@/features/admin-settings/server/runtime";
import { currentViewer } from "@/features/auth/server/runtime";
import { SectionLink } from "./section-link";

/** Administration is only offered to admins; its page checks again, as a layout is not rendered on every navigation. */
export async function AdminLink() {
  const viewer = await currentViewer(await headers());
  if (!viewer || !(await getAdminSettings().isAdmin(viewer))) return null;
  const t = await getTranslations("Settings");
  return <SectionLink href="/admin">{t("admin")}</SectionLink>;
}
