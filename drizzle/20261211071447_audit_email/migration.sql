ALTER TABLE `audit_log` ADD `email` text;--> statement-breakpoint
CREATE INDEX `audit_log_email_idx` ON `audit_log` (`email`,`id`);--> statement-breakpoint
UPDATE `audit_log` SET `email` = lower(json_extract(`details`, '$.email')) WHERE json_type(`details`, '$.email') = 'text';
