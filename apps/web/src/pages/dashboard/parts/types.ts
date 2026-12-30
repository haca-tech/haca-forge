import type { PlannedWorkStatus } from '@mmp/shared';

export interface PlannedWorkItem {
  id: string;
  title: string;
  type: string;
  /** The IST go-live day, 'YYYY-MM-DD'. */
  goLiveDate: string;
  status: PlannedWorkStatus;
}
