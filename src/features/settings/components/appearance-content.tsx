import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentViewer } from "@/features/auth/server/runtime";
import { AppearanceView } from "./appearance-view";

/** `/settings`: the first section of the general settings. */
export async function AppearanceContent() {
  const viewer = await currentViewer(await headers());
  if (!viewer) redirect("/sign-in");
  return <AppearanceView />;
}
