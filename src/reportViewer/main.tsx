import { createRoot } from 'react-dom/client';
import '../styles/variables.scss';
import { ReportViewer } from './ReportViewer';
import { initViewerRuntime } from './viewerRuntime';
import type { ReportPayload } from './payload';
import './viewerBase.scss';

// Entry of the standalone report viewer (built by vite.reportViewer.config.ts into one script and one
// stylesheet). The exported file embeds the payload as JSON; there is no network access here.
const node = document.getElementById('nexus-report');
if (node?.textContent) {
  const payload = JSON.parse(node.textContent) as ReportPayload;
  initViewerRuntime(payload);
  document.documentElement.lang = payload.language;
  createRoot(document.getElementById('root')!).render(<ReportViewer payload={payload} />);
}
