import { redirect } from "next/navigation";

export default function IngestRedirectPage() {
  redirect("/documents?tab=upload");
}
