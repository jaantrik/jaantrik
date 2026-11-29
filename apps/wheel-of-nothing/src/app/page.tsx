import { Logo } from "../components/Logo.tsx";
import { DEFAULT_TAGLINE } from "../content/taglines.ts";

// Placeholder: replaced by the landing page.
export default function Home() {
  return (
    <main className="page">
      <Logo tagline={DEFAULT_TAGLINE} />
    </main>
  );
}
