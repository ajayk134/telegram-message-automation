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
  last_connected_at?: string | null;
  flood_until?: string | null;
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
  batch_id?: string | null;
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
  scheduled_start_at?: string | null;
  max_sends_per_target: number;
  message_count: number;
  group_count: number;
  message_ids: number[];
  group_ids: number[];
  sent_count: number;
  failed_count: number;
  sent_today: number;
  last_run_at?: string | null;
  next_run_at?: string | null;
  completed_at?: string | null;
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
  account_name?: string | null;
}

export interface CampaignDetail {
  campaign: Campaign;
  messages: { id: number; text: string; enabled: boolean }[];
  targets: CampaignTarget[];
  logs: { id: number; created_at: string; level: string; event: string; message: string }[];
  pending_jobs: number;
  failed_jobs: number;
}

export interface CampaignTemplate {
  id: number;
  name: string;
  description?: string | null;
  config: Record<string, unknown>;
  created_at: string;
}

export interface CampaignComparison {
  campaign_id: number;
  name: string;
  account_name: string;
  status: string;
  sent: number;
  failed: number;
  pending: number;
  success_rate: number;
  last_run_at?: string | null;
  next_run_at?: string | null;
}

export interface Delivery {
  id: number;
  campaign_id: number;
  campaign_name: string;
  account_id: number;
  account_name: string;
  group_id: number;
  group_title?: string | null;
  group_link: string;
  message_preview: string;
  status: string;
  attempts: number;
  error?: string | null;
  scheduled_at: string;
  sent_at?: string | null;
  created_at: string;
}

export interface DeliveryStats {
  sent: number;
  failed: number;
  pending: number;
  sending: number;
  total: number;
  success_rate: number;
  sent_last_hour: number;
  failed_last_hour: number;
}
