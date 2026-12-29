CREATE TABLE `alumni_attempts` (
	`discord_user_id` text PRIMARY KEY NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `departments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`barred` integer DEFAULT false NOT NULL,
	`role_id` text NOT NULL,
	`role_owned` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `departments_slug_unique` ON `departments` (`slug`);--> statement-breakpoint
CREATE TABLE `game_categories` (
	`game_id` integer NOT NULL,
	`position` integer NOT NULL,
	`category_id` text NOT NULL,
	PRIMARY KEY(`game_id`, `position`),
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `game_managers` (
	`student_id` text NOT NULL,
	`game_id` integer NOT NULL,
	PRIMARY KEY(`student_id`, `game_id`),
	FOREIGN KEY (`student_id`) REFERENCES `staff`(`student_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `games` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`emoji` text NOT NULL,
	`role_id` text NOT NULL,
	`role_owned` integer NOT NULL,
	`manager_role_id` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `games_slug_unique` ON `games` (`slug`);--> statement-breakpoint
CREATE TABLE `links` (
	`student_id` text PRIMARY KEY NOT NULL,
	`discord_user_id` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `links_discordUserId_unique` ON `links` (`discord_user_id`);--> statement-breakpoint
CREATE TABLE `participant_games` (
	`student_id` text NOT NULL,
	`game_id` integer NOT NULL,
	`team_id` integer,
	PRIMARY KEY(`student_id`, `game_id`),
	FOREIGN KEY (`student_id`) REFERENCES `participants`(`student_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `participants` (
	`student_id` text PRIMARY KEY NOT NULL,
	`nickname` text NOT NULL,
	`alumni` integer DEFAULT false NOT NULL,
	`secret_hash` text,
	CONSTRAINT "participants_alumni_secret" CHECK("participants"."alumni" = 0 or "participants"."secret_hash" is not null)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff` (
	`student_id` text PRIMARY KEY NOT NULL,
	`nickname` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff_departments` (
	`student_id` text NOT NULL,
	`department_id` integer NOT NULL,
	PRIMARY KEY(`student_id`, `department_id`),
	FOREIGN KEY (`student_id`) REFERENCES `staff`(`student_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `teams` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`game_id` integer NOT NULL,
	`name` text NOT NULL,
	`role_id` text NOT NULL,
	`text_channel_id` text NOT NULL,
	`voice_channel_id` text NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teams_gameId_name_unique` ON `teams` (`game_id`,`name`);