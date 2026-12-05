import { ExternalLink } from 'lucide-react';

export function isProjectApiDisabledError(message: string): boolean {
  return /has not been used in project|is disabled|accessNotConfigured/i.test(message);
}

interface GoogleApiErrorAlertProps {
  error: string;
}

export function GoogleApiErrorAlert({ error }: GoogleApiErrorAlertProps) {
  const consoleEnableUrl = error.match(
    /https:\/\/console(?:\.developers|\.cloud)?\.google\.com\/[^\s]+/i
  )?.[0];
  const projectNumber = error.match(/project\s+(\d+)/i)?.[1];

  return (
    <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200 space-y-2.5 [overflow-wrap:anywhere]">
      <p>{error}</p>
      {consoleEnableUrl && (
        <div className="space-y-2 pt-0.5">
          <a
            href={consoleEnableUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-3 py-1.5 text-[11px] font-semibold text-white transition"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span>Enable YouTube Data API v3 in Google Cloud</span>
          </a>
          <p className="text-[11px] text-rose-100/80 leading-relaxed">
            {projectNumber
              ? `Enable it specifically in project ${projectNumber} (the project owning your OAuth Client ID), wait ~1 minute, and retry. `
              : 'After clicking Enable in Google Cloud Console, wait ~1 minute and retry. '}
            Or search public YT / YT Music playlists and URLs anytime without enabling this API.
          </p>
        </div>
      )}
    </div>
  );
}
