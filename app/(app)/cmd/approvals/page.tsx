import { redirect } from "next/navigation";

/** The Approvals menu opens the first tab. */
export default function Page() {
  redirect("/cmd/approvals/cmd");
}
