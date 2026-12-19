import { isKinstaConfigured } from './kinstaClient';
import { kinstaModule } from './agentTools';
import type { ReavePlugin } from '../_shared/types';
import { kinstaHelperCommands } from './helperCommands';

/**
 * Kinsta™ WordPress hosting — sellable add-on, off unless `kinsta` is in
 * install config `features[]`. Not enabled on current Reave installs.
 */
export const kinstaPlugin: ReavePlugin = {
  id: 'kinsta',
  feature: 'kinsta',
  configured: isKinstaConfigured,
  agentTools: kinstaModule,
  helperCommands: kinstaHelperCommands,
};
