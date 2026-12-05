export interface SourceDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  fix?: string;
  file?: string;
  line?: number;
  column?: number;
}
export interface SourceManifest {
  id?: string;
  capabilities?: unknown;
  settings?: unknown;
  min_nexus_version?: string | null;
}
export function validateSource(args: { ts: unknown; catalog: unknown; manifest: SourceManifest | null; text: string; file?: string }): SourceDiagnostic[];
