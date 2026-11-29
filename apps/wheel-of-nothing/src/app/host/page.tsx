import type { Metadata } from "next";
import { Logo } from "../../components/Logo.tsx";

export const metadata: Metadata = {
  title: "Host a game",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="page">
      <Logo size="md" as="div" />
      <h1>Host a game</h1>
      <p>The big-screen host view is coming soon.</p>
    </main>
  );
}
