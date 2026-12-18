import { useSyncExternalStore } from 'react';
import type {
  SimActuatorTelemetry,
  SimGripTelemetry,
  SimJointReading,
  SimKinematicsTelemetry,
  SimSpringTelemetry,
} from './simProtocol';

export interface ExternalStore<T> {
  getSnapshot: () => T;
  set: (next: T | ((prev: T) => T)) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createExternalStore<T>(initialValue: T): ExternalStore<T> {
  let state = initialValue;
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => state,
    set: (next) => {
      const candidate = typeof next === 'function' ? (next as (prev: T) => T)(state) : next;
      if (Object.is(candidate, state)) return;
      state = candidate;
      listeners.forEach((fn) => fn());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useExternalStore<T>(store: ExternalStore<T>): T;
export function useExternalStore<T, S>(store: ExternalStore<T>, selector: (state: T) => S): S;
export function useExternalStore<T, S = T>(
  store: ExternalStore<T>,
  selector?: (state: T) => S
): T | S {
  return useSyncExternalStore(
    store.subscribe,
    () => (selector ? selector(store.getSnapshot()) : store.getSnapshot()),
    () => (selector ? selector(store.getSnapshot()) : store.getSnapshot())
  );
}

export interface Hovered3dOverlay {
  id: string;
  label: string;
  sub: string;
  cx: number;
  cy: number;
  hole: boolean;
}

export interface SimLiveTelemetrySnapshot {
  simTimeSec: number;
  telemetry: SimActuatorTelemetry[];
  readings: SimJointReading[];
  springTelemetry: SimSpringTelemetry[];
  kinematics: SimKinematicsTelemetry | null;
  contacts: string[];
  grips: SimGripTelemetry[];
}

export const INITIAL_SIM_LIVE_TELEMETRY: SimLiveTelemetrySnapshot = {
  simTimeSec: 0,
  telemetry: [],
  readings: [],
  springTelemetry: [],
  kinematics: null,
  contacts: [],
  grips: [],
};

export const FALLBACK_SIM_TELEMETRY_STORE: ExternalStore<SimLiveTelemetrySnapshot> =
  createExternalStore<SimLiveTelemetrySnapshot>(INITIAL_SIM_LIVE_TELEMETRY);
