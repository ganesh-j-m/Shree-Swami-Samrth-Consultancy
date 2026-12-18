import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { ApiError, download } from "./api";

/** Authenticated fetch of a protected file as a blob URL (documents are never public URLs). */
export async function fetchBlob(path: string): Promise<{ url: string; type: string }> {
  const res = await fetch("/api" + path, { credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" } });
  if (!res.ok) throw new ApiError(res.status, "Could not load the file");
  const b = await res.blob();
  return { url: URL.createObjectURL(b), type: b.type };
}

export function useBlobUrl(path: string | null) {
  const [s, setS] = useState<{ url: string | null; type: string; error: boolean; loading: boolean }>({ url: null, type: "", error: false, loading: !!path });
  useEffect(() => {
    if (!path) return;
    let alive = true, made: string | null = null;
    setS({ url: null, type: "", error: false, loading: true });
    fetchBlob(path).then((r) => { made = r.url; alive ? setS({ url: r.url, type: r.type, error: false, loading: false }) : URL.revokeObjectURL(r.url); }).catch(() => alive && setS({ url: null, type: "", error: true, loading: false }));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [path]);
  return s;
}

/** Full-screen preview of a PDF or image stored behind authentication. */
export function PreviewModal({ path, title, downloadPath, onClose }: { path: string; title: string; downloadPath?: string; onClose(): void }) {
  const { url, type, error, loading } = useBlobUrl(path);
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-2 sm:p-6" role="dialog" aria-label={title} onClick={onClose}>
      <div className="flex h-full max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <h3 className="min-w-0 flex-1 truncate font-bold">{title}</h3>
          {downloadPath && <button className="btn-secondary px-3 py-1.5" onClick={() => download(downloadPath + (downloadPath.includes("?") ? "&" : "?") + "download=1", title).catch(() => {})}><Download size={14} />Download</button>}
          <button className="btn-ghost p-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-slate-100">
          {loading && <p className="p-8 text-center text-sm text-slate-500">Loading…</p>}
          {error && <p className="p-8 text-center text-sm text-red-600">Could not load this file.</p>}
          {url && (type.startsWith("image/") ? <img src={url} alt={title} className="mx-auto max-h-full max-w-full object-contain p-2" /> : <iframe title={title} src={url} className="h-full min-h-[70vh] w-full" />)}
        </div>
      </div>
    </div>
  );
}

export function BlobImg({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const { url, error } = useBlobUrl(path);
  if (error) return <div className={`flex items-center justify-center bg-slate-100 text-xs text-slate-400 ${className ?? ""}`}>No image</div>;
  return url ? <img src={url} alt={alt} className={className} /> : <div className={`skeleton ${className ?? ""}`} />;
}
