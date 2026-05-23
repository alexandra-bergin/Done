CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`affected_member_ids` text DEFAULT '[]' NOT NULL,
	`related_event_ids` text DEFAULT '[]' NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`dismissed_at` integer,
	`snoozed_until` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chat_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`channel` text NOT NULL,
	`external_id` text NOT NULL,
	`family_member_id` text,
	`started_at` integer NOT NULL,
	`last_turn_at` integer NOT NULL,
	FOREIGN KEY (`family_member_id`) REFERENCES `family_members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `chat_turns` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`role` text NOT NULL,
	`text` text,
	`tool_calls` text,
	`tool_results` text,
	`channel_message_id` text,
	`created_at` integer NOT NULL,
	`latency_ms` integer,
	`input_tokens` integer,
	`output_tokens` integer,
	FOREIGN KEY (`session_id`) REFERENCES `chat_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chat_turns_session_idx` ON `chat_turns` (`session_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `credentials` (
	`integration_id` text PRIMARY KEY NOT NULL,
	`encrypted_blob` text NOT NULL,
	`iv` text NOT NULL,
	`expires_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `digests` (
	`id` text PRIMARY KEY NOT NULL,
	`week_start` text NOT NULL,
	`markdown` text NOT NULL,
	`generated_at` integer NOT NULL,
	`sent_at` integer,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`integration_id` text NOT NULL,
	`gmail_message_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`received_at` integer NOT NULL,
	`from_addr` text NOT NULL,
	`to_addrs` text DEFAULT '[]' NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`body_text` text,
	`body_html` text,
	`labels` text DEFAULT '[]' NOT NULL,
	`parsed_at` integer,
	`classification` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_gmail_id_unique` ON `email_messages` (`integration_id`,`gmail_message_id`);--> statement-breakpoint
CREATE INDEX `email_received_idx` ON `email_messages` (`received_at`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`source_integration_id` text NOT NULL,
	`source_external_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`start_ts` integer NOT NULL,
	`end_ts` integer,
	`all_day` integer DEFAULT false NOT NULL,
	`location` text,
	`owner_member_ids` text DEFAULT '[]' NOT NULL,
	`kind` text DEFAULT 'calendar' NOT NULL,
	`metadata` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`source_integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_source_unique` ON `events` (`source_integration_id`,`source_external_id`);--> statement-breakpoint
CREATE INDEX `events_start_idx` ON `events` (`start_ts`);--> statement-breakpoint
CREATE TABLE `family_members` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`color` text DEFAULT '#888888' NOT NULL,
	`dob` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `households` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`timezone` text DEFAULT 'America/New_York' NOT NULL,
	`zip` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `inbox_items` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`email_message_id` text,
	`received_at` integer NOT NULL,
	`sender` text,
	`subject` text,
	`body` text,
	`raw_uri` text,
	`processed` integer DEFAULT false NOT NULL,
	`classification` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`email_message_id`) REFERENCES `email_messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`adapter_id` text NOT NULL,
	`owner_member_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`config` text DEFAULT '{}' NOT NULL,
	`last_sync_at` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_member_id`) REFERENCES `family_members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `integ_adapter_owner_idx` ON `integrations` (`adapter_id`,`owner_member_id`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`inbox_item_id` text NOT NULL,
	`host` text,
	`party_for_kid_id` text,
	`event_ts` integer,
	`location` text,
	`rsvp_url` text,
	`rsvp_status` text DEFAULT 'pending' NOT NULL,
	`metadata` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`inbox_item_id`) REFERENCES `inbox_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`party_for_kid_id`) REFERENCES `family_members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `member_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`family_member_id` text NOT NULL,
	`channel` text NOT NULL,
	`external_id` text NOT NULL,
	`display_name` text,
	`allowlisted_at` integer NOT NULL,
	`allowlisted_by` text,
	`revoked_at` integer,
	FOREIGN KEY (`family_member_id`) REFERENCES `family_members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`allowlisted_by`) REFERENCES `family_members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_channels_unique` ON `member_channels` (`channel`,`external_id`);--> statement-breakpoint
CREATE TABLE `pending_confirmations` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`tool_name` text NOT NULL,
	`tool_input` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `chat_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`due_ts` integer,
	`assignee_member_id` text,
	`status` text DEFAULT 'open' NOT NULL,
	`source_integration_id` text,
	`source_external_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`assignee_member_id`) REFERENCES `family_members`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_integration_id`) REFERENCES `integrations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `weather_daily` (
	`id` text PRIMARY KEY NOT NULL,
	`zip` text NOT NULL,
	`date` text NOT NULL,
	`high_f` integer NOT NULL,
	`low_f` integer NOT NULL,
	`precipitation_prob` integer NOT NULL,
	`summary` text NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weather_zip_date_unique` ON `weather_daily` (`zip`,`date`);