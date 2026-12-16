-- Add only fixed, aggregate categories. Existing clients continue to use the original pairs.
ALTER TABLE browser_activity
  DROP CONSTRAINT browser_activity_action_check,
  DROP CONSTRAINT browser_activity_page_check,
  DROP CONSTRAINT browser_activity_check,
  ADD CONSTRAINT browser_activity_pair_check CHECK (
    (page IN ('home','package','report','other','project') AND action='page_view') OR
    (page='home' AND action='search') OR
    (page='package' AND action='version_selected') OR
    (page='report' AND action IN ('evidence_opened','share_copied')) OR
    (page='project' AND action IN ('project_checked','project_all','project_partial','project_none','project_report_opened'))
  );
