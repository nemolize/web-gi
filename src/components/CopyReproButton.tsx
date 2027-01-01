import { useState } from "react";

import { panelButtonClass } from "@/components/control-classes";

export const CopyReproButton = ({
  reproductionUrl,
}: {
  readonly reproductionUrl: () => string | null;
}) => {
  const [status, setStatus] = useState("");
  const [fallback, setFallback] = useState<string | null>(null);
  const copy = async () => {
    setFallback(null);
    const url = reproductionUrl();
    if (url === null) {
      setStatus("The scene is still loading. Try again once it appears.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Copied.");
    } catch {
      setFallback(url);
      setStatus("Copy unavailable. Select the URL below and copy it manually.");
    }
  };
  return (
    <>
      <button
        type="button"
        className={panelButtonClass}
        onClick={() => void copy()}
      >
        Copy reproduction URL
      </button>
      <p aria-live="polite" className="text-xs text-neutral-400">
        {status}
      </p>
      {fallback !== null && (
        <textarea
          aria-label="Reproduction URL"
          readOnly
          value={fallback}
          onFocus={(event) => {
            event.target.select();
          }}
          className="h-24 w-full rounded border border-neutral-700 bg-neutral-900 p-2 font-mono text-xs"
        />
      )}
    </>
  );
};
