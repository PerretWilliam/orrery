import { useTranslations } from "next-intl";
import { TOKENS_PATH } from "@/features/agents/domain/tokens";
import { SectionLink } from "./section-link";

/** The title and the links between the sections, around the one shown. `adminLink` is the one only admins are offered. */
export function SettingsFrame({ adminLink, children }: { adminLink: React.ReactNode; children: React.ReactNode }) {
  const t = useTranslations("Settings");
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <nav aria-label={t("sections")} className="flex flex-wrap gap-1 border-b pb-3">
          <SectionLink href="/settings">{t("appearance")}</SectionLink>
          <SectionLink href={TOKENS_PATH}>{t("tokens")}</SectionLink>
          {adminLink}
        </nav>
      </div>
      {children}
    </div>
  );
}
