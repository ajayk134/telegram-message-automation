export interface Admin {
  id: number;
  username: string;
}

export interface Account {
  id: number;
  name: string;
  phone_masked: string;
  api_id: number;
  status: string;
  connected: boolean;
  enabled: boolean;
  tg_username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  last_error?: string | null;
  timezone: string;
  min_interval_seconds: number;
  max_interval_seconds: number;
  daily_limit: number;
  operating_hours_start: string;
  operating_hours_end: string;
  randomize_order: boolean;
  last_connected_at?: string | null;
  created_at: string;
}

export interface Message {
  id: number;
  account_id: number;
  text: string;
  weight: number;
  enabled: boolean;
  created_at: string;
}

export interface Group {
  id: number;
  account_id: number;
  link: string;
  kind: string;
  tg_id?: number | null;
  title?: string | null;
  username?: string | null;
  membership: string;
  join_authorized: boolean;
  sent_count: number;
  failed_count: number;
  last_sent_at?: string | null;
  last_checked_at?: string | null;
  flood_until?: string | null;
  last_error?: string | null;
}

export interface Campaign {
  id: number;
  account_id: number;
  account_name: string;
  name: string;
  status: string;
  min_interval_seconds: number;
  max_interval_seconds: number;
  daily_limit: number;
  operating_hours_start: string;
  operating_hours_end: string;
  timezone: string;
  randomize_messages: boolean;
  randomize_order: boolean;
  message_count: number;
  group_count: number;
  message_ids: number[];
  group_ids: number[];
  sent_count: number;
  failed_count: number;
  sent_today: number;
  last_run_at?: string | null;
  next_run_at?: string | null;
  last_error?: string | null;
  created_at: string;
}

export interface CampaignTarget {
  group_id: number;
  title?: string | null;
  link: string;
  membership: string;
  enabled: boolean;
  sent_count: number;
  failed_count: number;
  last_sent_at?: string | null;
  next_run_at?: string | null;
  last_error?: string | null;
}

export interface Overview {
  total_accounts: number;
  connected_accounts: number;
  total_campaigns: number;
  active_campaigns: number;
  paused_campaigns: number;
  messages_sent: number;
  messages_failed: number;
  messages_pending: number;
  sent_today: number;
  failed_today: number;
  total_groups: number;
  groups_joined: number;
  last_send_at?: string | null;
  next_run_at?: string | null;
}

export interface TimeseriesPoint {
  bucket: string;
  sent: number;
  failed: number;
}

export interface LogEntry {
  id: number;
  created_at: string;
  level: string;
  event: string;
  message: string;
  account_id?: number | null;
  campaign_id?: number | null;
  group_id?: number | null;
  meta?: Record<string, unknown> | null;
}

export interface AccountAnalytics {
  account_id: number;
  name: string;
  status: string;
  sent: number;
  failed: number;
  pending: number;
}

export interface GroupAnalytics {
  group_id: number;
  title?: string | null;
  link: string;
  sent: number;
  failed: number;
  membership: string;
}
