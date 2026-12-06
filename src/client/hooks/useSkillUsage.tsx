import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from './useInventory';
import type { Inventory, UsageEvent } from '../lib/types';

const SkillUsageContext = createContext<UsageEvent[] | null>(null);

function loadUsage(inv: Inventory | null, set: (events: UsageEvent[]) => void): () => void {
  let live = true;
  if (inv) invoke<UsageEvent[]>('skill_usage').then(events => { if (live) set(events); }).catch(() => undefined);
  return () => { live = false; };
}

export function SkillUsageProvider({ children }: { children: ReactNode }) {
  const { data } = useInventory();
  const [events, setEvents] = useState<UsageEvent[]>([]);
  useEffect(() => loadUsage(data, setEvents), [data]);
  return <SkillUsageContext.Provider value={events}>{children}</SkillUsageContext.Provider>;
}

export function useSkillUsage(): UsageEvent[] {
  const events = useContext(SkillUsageContext);
  if (!events) throw new Error('useSkillUsage must be used inside SkillUsageProvider');
  return events;
}
