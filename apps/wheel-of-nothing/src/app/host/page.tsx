import type { Metadata } from "next";
import { HostApp } from "../../components/host/HostApp.tsx";

export const metadata: Metadata = {
  title: "Host a game",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <HostApp />;
}
