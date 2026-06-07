import type { Metadata } from "next";
import { readFileSync } from "fs";
import { join } from "path";
import { getDateOverrideScript } from '@/lib/dateOverride';
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rl_Obsidian",
  description: "Dashboard template for RL environment state management.",
};

const gradeScript = readFileSync(
  join(process.cwd(), "public", "grade.js"),
  "utf-8"
).replace(/<\/script>/gi, "<\\/script>");

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const dateScript = getDateOverrideScript();

  return (
    <html lang="en">
      <head>
        {dateScript ? (
          <script dangerouslySetInnerHTML={{ __html: dateScript }} />
        ) : null}
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: gradeScript }} />
        <main>{children}</main>
      </body>
    </html>
  );
}
