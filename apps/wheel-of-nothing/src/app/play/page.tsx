import type { Metadata } from "next";
import { PlayApp } from "../../components/play/PlayApp.tsx";

export const metadata: Metadata = {
  title: "Join a game",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <PlayApp />;
}
