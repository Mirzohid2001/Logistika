import type { ReactElement } from 'react';

/** Contract between feature modules and the app shell (App.tsx, Profile.tsx). */
export type MarketplaceRole = 'client' | 'driver';

export interface ModuleRoute {
  path: string;
  element: ReactElement;
  /** Omit to register the route for both marketplace roles. */
  roles?: MarketplaceRole[];
}

export interface ModuleMenuItem {
  to: string;
  /** Already translated (call t() when building the item). */
  title: string;
  hint?: string;
  roles?: MarketplaceRole[];
}
