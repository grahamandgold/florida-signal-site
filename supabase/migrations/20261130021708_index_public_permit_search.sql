-- Recorded as index_public_permit_search on the existing production project.
-- Each index was first built CONCURRENTLY and verified valid/ready to avoid
-- blocking writes. This idempotent migration records the same definitions.
-- No table data, grants, RLS policies, collectors or schedules change.
CREATE INDEX IF NOT EXISTS idx_permits_address_trgm ON public.permits USING gin (address gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_permits_contractor_trgm ON public.permits USING gin (contractor_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_permits_description_trgm ON public.permits USING gin (description gin_trgm_ops);
