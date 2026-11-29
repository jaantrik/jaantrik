interface LogoProps {
  tagline?: string;
  size?: "lg" | "md" | "sm";
  as?: "h1" | "div";
}

/** "Wheel of Nothing" wordmark with an optional tagline underneath. */
export function Logo({ tagline, size = "lg", as: Tag = "h1" }: LogoProps) {
  return (
    <div className={`logo logo-${size}`}>
      <Tag className="logo-title">
        Wheel of <span>Nothing</span>
      </Tag>
      {tagline ? <p className="logo-tagline">{tagline}</p> : null}
    </div>
  );
}
