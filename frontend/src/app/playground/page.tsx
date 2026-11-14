import { redirect } from "next/navigation";

export default function PlaygroundRedirectPage() {
  redirect("/chat");
}
