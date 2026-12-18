import { useCallback, useEffect, useRef } from 'react';
import { useToast } from '../components/common/Toast/Toast';
import { useMultiplex, useTopicCallback } from '../hooks/useMultiplexSocket';
import { useTranslation } from '../lib/i18n';
import { dismissLoadProblem, getLoadProblems, LOAD_PROBLEMS_TOPIC, type LoadProblem } from '../api/loadProblems';

// The user has to read where the original went and which sections reset, so
// this outlasts the toast default.
const LOAD_PROBLEM_TOAST_MS = 60000;

const TITLE_KEY = 'loadProblems.title';

// Mounted at the layout root. The service lists a file it could not read in full
// until a dashboard has shown it once; showing it dismisses it there, so a restart
// that finds the same file again is the only thing that raises it twice.
export function LoadProblemToasts() {
  const { t } = useTranslation();
  const { push } = useToast();
  const connected = useMultiplex()?.connected ?? false;
  const announced = useRef(new Set<string>());
  // The locale loads after the first render; a problem announced before then would be dismissed showing raw keys.
  const translated = t(TITLE_KEY) !== TITLE_KEY;

  const describe = useCallback((problem: LoadProblem) => {
    if (problem.restored && problem.keptPath) {
      return problem.appId
        ? { title: t('loadProblems.appRestoredTitle', { app: problem.appName || problem.appId }), body: t('loadProblems.appRestored', { path: problem.keptPath }) }
        : { title: t('loadProblems.restoredTitle'), body: t('loadProblems.restored', { file: problem.file, path: problem.keptPath }) };
    }
    if (problem.appId) {
      const app = problem.appName || problem.appId;
      return problem.keptPath
        ? { title: t('loadProblems.appTitle', { app }), body: t('loadProblems.app', { path: problem.keptPath }) }
        : { title: t('loadProblems.appNoCopyTitle', { app }), body: t('loadProblems.appNoCopy') };
    }
    const title = t(TITLE_KEY);
    const sections = problem.sections.join(', ');
    if (problem.sections.length > 0) {
      return {
        title,
        body: problem.keptPath
          ? t('loadProblems.sections', { file: problem.file, sections, path: problem.keptPath })
          : t('loadProblems.sectionsNoCopy', { file: problem.file, sections }),
      };
    }
    return {
      title,
      body: problem.keptPath
        ? t('loadProblems.file', { file: problem.file, path: problem.keptPath })
        : t('loadProblems.fileNoCopy', { file: problem.file }),
    };
  }, [t]);

  const check = useCallback(async () => {
    if (!translated) return;
    const response = await getLoadProblems();
    for (const problem of response?.problems ?? []) {
      if (announced.current.has(problem.id)) continue;
      announced.current.add(problem.id);
      push({ ...describe(problem), durationMs: LOAD_PROBLEM_TOAST_MS });
      void dismissLoadProblem(problem.id);
    }
  }, [translated, describe, push]);

  // On mount, and again when the socket (re)connects: a service restart raises its problems before any dashboard subscribes.
  useEffect(() => { void check(); }, [check, connected]);

  useTopicCallback(LOAD_PROBLEMS_TOPIC, true, () => { void check(); });

  return null;
}
