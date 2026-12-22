/**
 * Lazy scheduler for Industry Trend Posts poll.
 */
import { serverEnv } from './serverEnv';
import { industryResearchEnabled, runIndustryResearch } from './industryResearchEngine';

let _timer: ReturnType<typeof setInterval> | null = null;

function pollIntervalMs(): number {
  const min = Number(serverEnv('INDUSTRY_RESEARCH_POLL_MINUTES') || 60);
  return Math.max(15, Math.min(min, 720)) * 60_000;
}

export function industryResearchPollSecret(): string | null {
  return serverEnv('INDUSTRY_RESEARCH_POLL_SECRET')?.trim() || null;
}

export function ensureIndustryResearchScheduler(): void {
  if (_timer) return;
  if (!industryResearchEnabled()) return;
  if (!serverEnv('DATABASE_URL')?.trim()) return;

  const ms = pollIntervalMs();
  void runIndustryResearch({ source: 'cron' }).catch((e) =>
    console.warn('[industry-research] initial run failed', e),
  );
  _timer = setInterval(() => {
    void runIndustryResearch({ source: 'cron' }).catch((e) =>
      console.warn('[industry-research] run failed', e),
    );
  }, ms);
  console.info('[industry-research] scheduler started', { intervalMinutes: ms / 60_000 });
}

export async function industryResearchSchedulerStatus(): Promise<Record<string, unknown>> {
  return {
    pollMinutes: Number(serverEnv('INDUSTRY_RESEARCH_POLL_MINUTES') || 60),
  };
}
