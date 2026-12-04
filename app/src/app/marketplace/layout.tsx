import type { ReactNode } from "react";
import { MarketplaceAuthProvider } from "./MarketplaceAuthProvider";

export default function MarketplaceLayout({ children }: { children: ReactNode }) {
  return <MarketplaceAuthProvider>{children}</MarketplaceAuthProvider>;
}
