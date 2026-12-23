-- B2 v2: the last dispatch step a render reached inside POST /v1/ai/renders
-- ('uploaded', 'el_sent', 'fal_sent', 'queued'), so a job left 'reserved'
-- shows where its request died. Diagnostic only; never sent to the app.
ALTER TABLE ai_render_jobs ADD COLUMN dispatch_stage TEXT;
