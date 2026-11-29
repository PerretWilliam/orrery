import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { TokensContent } from "@/features/agents/components/tokens-content";
import { CardsLoading } from "@/features/repos/components/skeletons";

export default function TokensPage(props: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const t = useTranslations("Tokens");
  return (
    <Suspense fallback={<CardsLoading section heading={t("title")} intro={t("intro")} cards={[t("listTitle"), t("formTitle")]} />}>
      <TokensContent {...props} />
    </Suspense>
  );
}
