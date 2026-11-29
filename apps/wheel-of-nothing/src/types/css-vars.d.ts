// Lets components set CSS custom properties (e.g. `--team`, `--tile`) in `style`.
import "react";

declare module "react" {
  interface CSSProperties {
    [property: `--${string}`]: string | number | undefined;
  }
}
