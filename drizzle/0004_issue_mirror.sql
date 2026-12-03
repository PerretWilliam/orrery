CREATE TABLE "mirror_sync" (
	"repository_id" uuid PRIMARY KEY NOT NULL,
	"issues_etag" text,
	"milestones_etag" text,
	"labels_etag" text,
	"synced_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mirrored_issues" (
	"repository_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"state" text NOT NULL,
	"labels" text[] NOT NULL,
	"assignees" text[] NOT NULL,
	"milestone" integer,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "mirrored_issues_repository_id_number_pk" PRIMARY KEY("repository_id","number"),
	CONSTRAINT "mirrored_issues_state_known" CHECK ("mirrored_issues"."state" in ('open', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "mirrored_labels" (
	"repository_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"description" text,
	CONSTRAINT "mirrored_labels_repository_id_name_pk" PRIMARY KEY("repository_id","name")
);
--> statement-breakpoint
CREATE TABLE "mirrored_milestones" (
	"repository_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"state" text NOT NULL,
	"due_on" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "mirrored_milestones_repository_id_number_pk" PRIMARY KEY("repository_id","number"),
	CONSTRAINT "mirrored_milestones_state_known" CHECK ("mirrored_milestones"."state" in ('open', 'closed'))
);
--> statement-breakpoint
ALTER TABLE "mirror_sync" ADD CONSTRAINT "mirror_sync_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mirrored_issues" ADD CONSTRAINT "mirrored_issues_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mirrored_labels" ADD CONSTRAINT "mirrored_labels_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mirrored_milestones" ADD CONSTRAINT "mirrored_milestones_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mirrored_issues_labels_idx" ON "mirrored_issues" USING gin ("labels");--> statement-breakpoint
CREATE INDEX "mirrored_issues_milestone_idx" ON "mirrored_issues" USING btree ("repository_id","milestone");