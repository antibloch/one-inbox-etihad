import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "One Inbox",
  description: "Review incoming messages and confirm department records.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
