export type ManagedNotice =
  | { kind: 'started' }
  | { kind: 'paused'; bytes: number; events: number; pending: number }
  | { kind: 'progress'; bytes: number };
export type ManagedResult = {
  kind: 'complete' | 'failed' | 'cancelled' | 'limited';
  reason: string | null;
  bytes: number;
  events: number;
  statements: number;
  cleanup: boolean;
  stdout?: number;
  stderr?: number;
  prefix?: Uint8Array[];
  diagnostic?: string;
};
export type ManagedRun = {
  result: Promise<ManagedResult>;
  cancel?: () => Promise<void>;
  displayOnly?: () => Promise<void>;
  resumeWithUserFile?: () => Promise<boolean>;
};
export function supportsManagedRun(signal: AbortSignal): Promise<boolean>;
export function begin(source: string, policy?: {
  prefixCap?: number;
  max?: number;
  observe?: (notice: ManagedNotice) => void;
}): ManagedRun;
