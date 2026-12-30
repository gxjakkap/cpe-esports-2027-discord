ALTER TABLE `participant_games` ADD `in_game_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `participant_games` ADD `in_game_identifier` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `participant_games_gameId_inGameIdentifier_unique` ON `participant_games` (`game_id`,`in_game_identifier`);