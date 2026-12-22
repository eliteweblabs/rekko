import type { ReavePlugin } from '../_shared/types';
import { industryResearchAgentTools } from './agentTools';
import { isBraveConfigured } from '../../src/lib/braveClient';

export const industryResearchPlugin: ReavePlugin = {
  id: 'industry-research',
  feature: 'industry_research',
  configured: () => isBraveConfigured(),
  agentTools: industryResearchAgentTools,
};
