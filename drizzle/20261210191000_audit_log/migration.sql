CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY,
	`action` text NOT NULL,
	`outcome` text NOT NULL,
	`status` integer,
	`actor_id` text,
	`impersonator_id` text,
	`target_id` text,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`ip` text,
	`user_agent` text,
	`request_id` text,
	`details` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_actor_id_idx` ON `audit_log` (`actor_id`,`id`);--> statement-breakpoint
CREATE INDEX `audit_log_target_id_idx` ON `audit_log` (`target_id`,`id`);--> statement-breakpoint
CREATE INDEX `audit_log_created_at_idx` ON `audit_log` (`created_at`);