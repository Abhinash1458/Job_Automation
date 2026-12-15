"use client";
import { useEffect, useState } from "react";

const FILE = "/jobhunt-extension.zip";

// Shown until the extension answers. It notices the install by itself.
export default function GetExtension({ outdated }: { outdated: boolean }) {
  const [edge, setEdge] = useState(false);
  const [fits, setFits] = useState(true);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const ua = navigator.userAgent;
    setEdge(/Edg\//.test(ua));
    setFits(/Chrome\//.test(ua) && !/Mobile|Android/.test(ua));
  }, []);
  const page = edge ? "edge://extensions" : "chrome://extensions";

  return (
    <div id="get-extension" className="mb-5 rounded-lg bg-tint p-5">
      <h3 className="font-bold">{outdated ? "Update the browser extension" : "First, add the browser extension"}</h3>
      <p className="mt-1">It opens the job sites in your own browser, where you log in as usual. You only do this once.</p>
      {!fits ? (
        <p className="mt-3 font-medium">Open this page in Chrome or Edge on a computer to add it. Jobs it finds also show up here.</p>
      ) : (
        <ol className="mt-4 list-decimal space-y-2.5 pl-5">
          <li>
            <a href={FILE} download className="btn btn-primary btn-sm mr-2">Download the extension</a>
            Then right-click the file and choose Extract All. {outdated ? "Replace the old folder." : "Keep that folder; the browser uses it from there."}
          </li>
          <li>
            Open a new tab and go to <code className="rounded bg-panel px-1.5 py-0.5 text-sm">{page}</code>{" "}
            <button type="button" className="btn btn-text btn-sm" onClick={() => navigator.clipboard.writeText(page).then(() => setCopied(true)).catch(() => {})}>
              {copied ? "Copied" : "Copy"}
            </button>
          </li>
          {outdated
            ? <li>Press the reload arrow on <b>JobHunt job sites</b>.</li>
            : <>
                <li>Turn on <b>Developer mode</b>.</li>
                <li>Press <b>Load unpacked</b> and choose the folder you extracted.</li>
              </>}
        </ol>
      )}
      {fits && <p className="mt-4 text-sm text-muted" role="status">Waiting for the extension. This box goes away when it&apos;s ready.</p>}
    </div>
  );
}
