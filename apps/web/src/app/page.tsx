import { redirect } from "next/navigation";

// "/" has no content of its own: the dashboard layout sends logged-out users to /login.
export default function Home() {
  redirect("/dashboard");
}
