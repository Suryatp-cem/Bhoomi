"use client";

import { useCallback, useEffect, useState } from "react";
import { Upload, Image, Trash2, Plus, Camera, Folder, CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { useI18n } from "@/lib/i18n";

type FarmImage = {
  id: number;
  farmer_id: number;
  farm_id: number | null;
  farm_record_id: number | null;
  image_url: string;
  caption: string | null;
  taken_at: string | null;
  created_at: string;
};

export default function FarmImagesPage() {
  return (<SessionGuard><Page /></SessionGuard>);
}

function Page() {
  const { t } = useI18n();
  const [images, setImages] = useState<FarmImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<Set<number>>(new Set());
  const [imageUrl, setImageUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/farm-images", { cache: "no-store" });
        const j = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (j.ok && Array.isArray(j.images)) setImages(j.images);
        else setError(j.error || "Failed to load images.");
      } catch { setError("Failed to load images."); } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, []);

  const uploadImage = async () => {
    if (!imageUrl.trim()) { setError("Please enter an image URL."); return; }
    setUploading(true); setError(null);
    try {
      const res = await fetch("/api/farm-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: imageUrl.trim(), caption: caption.trim() || null }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setSuccess("Image uploaded successfully.");
        setImageUrl(""); setCaption("");
        const res2 = await fetch("/api/farm-images", { cache: "no-store" });
        const j2 = await res2.json().catch(() => ({}));
        if (j2.ok && Array.isArray(j2.images)) setImages(j2.images);
      } else {
        setError(j.error || "Upload failed.");
      }
    } catch { setError("Upload failed."); } finally { setUploading(false); }
  };

  const deleteImage = async (id: number) => {
    if (!window.confirm("Delete this farm image?")) return;
    setDeleting((prev) => new Set([...prev, id]));
    try {
      const res = await fetch(`/api/farm-images?id=${id}`, { method: "DELETE", cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setSuccess("Image deleted.");
        setImages(images.filter((i) => i.id !== id));
      } else {
        setError(j.error || "Delete failed.");
      }
    } catch { setError("Delete failed."); } finally { setDeleting((prev) => { const n = new Set(prev); n.delete(id); return n; }); }
  };

  const fmtDate = (iso: string | null) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }); } catch { return iso; }
  };

  return (
    <AppShell title="Farm Images">
      <div className="space-y-6">
        <div className="card p-6 rounded-2xl border-[var(--forest)]">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">Farm Images</h2>
              <p className="mt-1 text-sm text-[var(--ink)]/70">Upload and manage photos of your farms.</p>
            </div>
            <button type="button" onClick={() => {}} className="hidden" />
          </div>

          {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 mb-4">{error}</div>}
          {success && <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800 mb-4">{success}</div>}

          {/* Upload form */}
          <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--cream)]/30 p-6 mb-6">
            <div className="flex items-center gap-2 mb-4"><Plus className="h-5 w-5 text-[var(--forest)]" /><h3 className="font-bold text-[var(--forest)]">Add Farm Image</h3></div>
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-[var(--ink)]/70">Image URL</label>
                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://example.com/farm-photo.jpg"
                  className="field w-full rounded-lg border border-[var(--forest)]/20 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--forest)]"
                />
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-[var(--ink)]/70">Caption (optional)</label>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="e.g. Rice field - flowering stage"
                  className="field w-full rounded-lg border border-[var(--forest)]/20 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--forest)]"
                />
              </div>
              <div className="flex items-end">
                <button type="button" onClick={uploadImage} disabled={uploading || !imageUrl.trim()}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl px-8 py-3 text-base font-bold shadow ${uploading || !imageUrl.trim() ? "opacity-50 cursor-not-allowed" : "bg-[var(--forest)] text-white hover:brightness-110"}`}>
                  {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />} {uploading ? "Uploading…" : "Upload Image"}
                </button>
              </div>
            </div>
          </section>

          {/* Gallery */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-[var(--forest)]">Your Farm Photos ({images.length})</h3>
            </div>
            {loading ? (
              <div className="flex items-center justify-center py-10"><p className="text-sm text-[var(--ink)]/60">Loading images…</p></div>
            ) : images.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-[var(--forest)]/20 bg-[var(--cream)]/30 p-12 text-center">
                <Camera className="mx-auto h-12 w-12 text-[var(--forest)]/30 mb-4" />
                <h3 className="font-bold text-[var(--ink)] mb-2">No farm images yet</h3>
                <p className="text-sm text-[var(--ink)]/60">Upload your first farm photo above.</p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {images.map((img) => (
                  <div key={img.id} className="rounded-xl border border-[var(--forest)]/10 overflow-hidden bg-[var(--obsidian-card-hi)] group">
                    <div className="relative aspect-video overflow-hidden">
                      <img
                        src={img.image_url}
                        alt={img.caption || "Farm image"}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        onError={(e) => { (e.target as HTMLImageElement).src = "https://via.placeholder.com/400x300?text=Image+Not+Available"; }}
                      />
                      <div className="absolute inset-0 bg-black/20 group-hover:bg-black/0 transition-colors"></div>
                      {deleting.has(img.id) && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Loader2 className="h-6 w-6 text-white animate-spin" />
                        </div>
                      )}
                      <button type="button" onClick={() => deleteImage(img.id)} disabled={deleting.has(img.id)}
                        className="absolute top-2 right-2 bg-black/50 hover:bg-black/70 text-white rounded-full p-2 transition-colors disabled:opacity-50"
                        aria-label="Delete image">
                        <Trash2 className="h-5 w-5" />
                      </button>
                    </div>
                    <div className="p-3">
                      {img.caption && <p className="text-sm font-semibold text-[var(--ink)] mb-1">{img.caption}</p>}
                      <p className="text-[10px] text-[var(--ink)]/50">{fmtDate(img.created_at)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function Loader2({ className }: { className?: string }) {
  return (<svg className={`animate-spin h-5 w-5 ${className ?? ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>);
}
