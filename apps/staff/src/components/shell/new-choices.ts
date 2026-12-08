import { Disc3, Megaphone, MicVocal, Package, Shirt, UserRound } from 'lucide-react';
import type { Place, PlaceGroup } from './shell-places';

/** The New menu, grouped as in the sidebar. Apart from shell-places, so its icons load only with the menu and the palette. */
export const newChoices = [
  {
    group: 'Catalog',
    choices: [
      { label: 'Release', href: '/items/new/?kind=release', icon: Disc3 },
      { label: 'Distro', href: '/items/new/?kind=distro', icon: Package },
      { label: 'Merch', href: '/items/new/?kind=merch', icon: Shirt },
      { label: 'Artist', href: '/content/?collection=artists&new=1', icon: UserRound },
    ],
  },
  {
    group: 'Website',
    choices: [
      { label: 'News', href: '/content/?collection=news&new=1', icon: Megaphone },
      { label: 'Show', href: '/content/?collection=shows&new=1', icon: MicVocal },
    ],
  },
] as const satisfies readonly { group: PlaceGroup; choices: readonly Omit<Place, 'area'>[] }[];
