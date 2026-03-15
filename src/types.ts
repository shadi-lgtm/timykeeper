export type SessionStatus = 'idle' | 'active' | 'paused';

export interface PausePeriod {
  start: string;
  end?: string;
}

export interface WorkSession {
  id: string;
  date: string;
  clockIn: string;
  clockOut?: string;
  pauses: PausePeriod[];
  totalHours: number;
  notes?: string;
}

export interface DailyStats {
  date: string;
  totalHours: number;
}
