import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { NO_OVERRIDES } from '../lib/configmap';
import type { MapOverrides } from '../lib/types';

function loadOverrides(set: (o: MapOverrides) => void): () => void {
  let live = true;
  invoke<MapOverrides>('get_map_overrides').then(o => { if (live) set(o); }).catch(() => undefined);
  return () => { live = false; };
}

export function useMapOverrides(): [MapOverrides, (o: MapOverrides) => void] {
  const [overrides, setOverrides] = useState<MapOverrides>(NO_OVERRIDES);
  useEffect(() => loadOverrides(setOverrides), []);
  return [overrides, setOverrides];
}
