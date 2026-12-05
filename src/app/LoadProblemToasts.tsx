import { useCallback, useEffect, useRef } from 'react';
import { useToast } from '../components/common/Toast/Toast';
import { useTopicCallback } from '../hooks/useMultiplexSocket';
import { useTranslation } from '../lib/i18n';
import { dismissLoadProblem, getLoadProblems, LOAD_PROBLEMS_TOPIC, type LoadProblem } from '../api/loadProblems';

// The user has to read where the original went and which sections reset, so
// this outlasts the toast default.
const LOAD_PROBLEM_TOAST_MS = 60000;

// Mounted at the layout root. The service lists a file it could not read in full
// until a dashboard has shown it once; showing it dismisses it there, so a restart
// that finds the same file again is the only thing that raises it twice.
export function LoadProblemToasts() {
  const { t } = useTranslation();
  const { push } = useToast();
  const announced = useRef(new Set<string>());

  const describe = useCallback((problem: LoadProblem) => {
    const path = problem.keptPath ?? t('loadProblems.noCopy');
    return problem.sections.length > 0
      ? t('loadProblems.sections', { file: problem.file, sections: problem.sections.join(', '), path })
      : t('loadProblems.file', { file: problem.file, path });
  }, [t]);

  const check = useCallback(async () => {
    const response = await getLoadProblems();
    for (const problem of response?.problems ?? []) {
      if (announced.current.has(problem.id)) continue;
      announced.current.add(problem.id);
      push({ title: t('loadProblems.title'), body: describe(problem), durationMs: LOAD_PROBLEM_TOAST_MS });
      void dismissLoadProblem(problem.id);
    }
  }, [describe, push, t]);

  useEffect(() => { void check(); }, [check]);

  useTopicCallback(LOAD_PROBLEMS_TOPIC, true, () => { void check(); });

  return null;
}
