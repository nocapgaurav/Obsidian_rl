import { redirect } from "next/navigation";

/**
 * Global 404 handler for the App Router. Any path that doesn't match a
 * defined route (or one that calls `notFound()`) is sent straight to the
 * home page — no 404 UI ever shown.
 *
 * `redirect()` throws a NEXT_REDIRECT that Next emits as a 307, so the
 * browser lands on `/` before render. This is a server component (no
 * "use client") so the redirect happens before any HTML reaches the client.
 */
export default function NotFound(): never {
  redirect("/");
}
