import { BomLauncher } from "@/components/bom/bom-launcher";

// Renders only after the client-side sign-in check in AppShell, so the server cannot prerender it.
export const instant = false;

export default function BomHomePage() {
  return <BomLauncher />;
}
