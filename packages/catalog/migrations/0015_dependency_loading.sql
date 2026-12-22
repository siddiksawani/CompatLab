-- Loads of installed dependencies, kept apart from the selected package's own groups.
ALTER TABLE runs
  DROP CONSTRAINT runs_probe_group_check,
  ADD CONSTRAINT runs_probe_group_check CHECK (probe_group IN ('root', 'subpaths', 'dependencies'));
