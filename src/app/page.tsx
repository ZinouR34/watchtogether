import { redirect } from "next/navigation";

/** The app has no marketing site: everything lives under /app (sign-in first). */
export default function Root() {
  redirect("/app");
}
