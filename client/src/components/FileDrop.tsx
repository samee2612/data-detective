import { useRef, useState } from "react";

export function FileDrop({
  files,
  samples,
  maxUploadMb,
  onUpload,
  onSample,
  disabled,
}: {
  files: string[];
  samples: string[];
  maxUploadMb: number;
  onUpload: (f: File) => Promise<string | undefined>;
  onSample: (name: string) => Promise<void>;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const handle = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setError(undefined);
    for (const f of Array.from(list)) {
      const err = await onUpload(f);
      if (err) setError(err);
    }
    setBusy(false);
  };

  return (
    <div>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">1 · Load data</h2>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          handle(e.dataTransfer.files);
        }}
        onClick={() => !disabled && input.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-5 text-center text-sm transition ${
          over ? "border-stone-700 bg-stone-100" : "border-stone-300 hover:border-stone-500"
        } ${disabled ? "pointer-events-none opacity-40" : ""}`}
      >
        <div className="text-2xl">📄</div>
        <div className="mt-1 font-medium">{busy ? "Uploading…" : "Drop a CSV or Excel file"}</div>
        <div className="text-xs text-stone-500">or click to browse · up to {maxUploadMb} MB</div>
        <input ref={input} type="file" accept=".csv,.xlsx,.xls" multiple hidden onChange={(e) => handle(e.target.files)} />
      </div>

      {error && <div className="mt-2 rounded-md bg-red-50 px-2 py-1.5 text-xs text-red-700 ring-1 ring-red-200">{error}</div>}

      {samples.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-xs text-stone-500">or try a sample:</div>
          {samples.map((s) => (
            <button
              key={s}
              disabled={disabled}
              onClick={() => onSample(s)}
              className="mr-1 mb-1 rounded-full bg-stone-100 px-2.5 py-1 font-mono text-xs text-stone-700 ring-1 ring-stone-200 hover:bg-stone-200"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <ul className="mt-3 space-y-1">
          {files.map((f) => (
            <li key={f} className="flex items-center gap-2 rounded-md bg-emerald-50 px-2 py-1 font-mono text-xs text-emerald-900 ring-1 ring-emerald-200">
              <span>✓</span>
              <span className="truncate">{f}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
