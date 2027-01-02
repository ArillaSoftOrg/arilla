/** Tanıtım girişi: tasarım `ONBOARDING_DESIGN` ile seçilir (`dupe` varsayılan; `minimal`, `classic` önceki sürümler). */
import { ONBOARDING_DESIGN } from "../../lib/onboarding";
import { ClassicOnboarding } from "./classic";
import { DupeOnboarding } from "./dupe";
import { MinimalOnboarding } from "./minimal";

export function Onboarding({ onFinish }: { onFinish: (result: "done" | "skipped") => void }) {
  if (ONBOARDING_DESIGN === "classic") return <ClassicOnboarding onFinish={onFinish} />;
  if (ONBOARDING_DESIGN === "minimal") return <MinimalOnboarding onFinish={onFinish} />;
  return <DupeOnboarding onFinish={onFinish} />;
}
