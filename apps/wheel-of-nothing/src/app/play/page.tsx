import type { Metadata } from "next";
import { Logo } from "../../components/Logo.tsx";

export const metadata: Metadata = {
  title: "Join a game",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="page">
      <Logo size="md" as="div" />
      <h1>Join a game</h1>
      <p>The phone controller is coming soon.</p>
    </main>
  );
}
