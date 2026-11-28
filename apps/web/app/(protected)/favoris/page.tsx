import { FavoritesView } from './favorites-view';

// La vue privée attend que la session navigateur soit vérifiée par le layout.
export const instant = false;

export default function FavorisPage() {
  return <FavoritesView />;
}
