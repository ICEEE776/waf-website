-- Hand-off status on wa_requests (rows with intent "human"): open -> contacted -> closed, and back.
-- Nobody marks it within STAFF_REMINDER_MIN (10 min): the same alert goes to the backup staff, once.
-- The agent closes a hand-off when the customer says his need is done; staff use "تم ت12", "اغلاق ت12", "فتح ت12".
-- Applied to the live project on 2027-01-01. Safe to run again.
alter table public.wa_requests
  add column if not exists status text not null default 'open' check (status in ('open', 'contacted', 'closed')),
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by text,
  add column if not exists close_note text,
  add column if not exists escalated_at timestamptz, -- when the alert went on to the backup staff
  add column if not exists alert_text text;         -- the alert the primary got, resent to the backup
create index if not exists wa_requests_phone_status on public.wa_requests (phone, status);
