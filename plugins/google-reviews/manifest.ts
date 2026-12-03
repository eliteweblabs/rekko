import type { ReavePlugin } from '../_shared/types';
import { getGoogleMapsApiKey } from '../../src/lib/googleMapsApiKey';

/** Public Google™ reviews. Listing in Admin → Settings. Placement in site JSON. */
export const googleReviewsPlugin: ReavePlugin = {
  id: 'google-reviews',
  feature: 'google_reviews',
  configured: () => Boolean(getGoogleMapsApiKey()),
};
