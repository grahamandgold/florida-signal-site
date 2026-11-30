-- Complete the existing full field map's five-field substring search indexes.
-- Built CONCURRENTLY first, then recorded idempotently in production migration history.
CREATE INDEX IF NOT EXISTS idx_permits_number_trgm ON public.permits USING gin (permit_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_permits_type_trgm ON public.permits USING gin (permit_type gin_trgm_ops);
