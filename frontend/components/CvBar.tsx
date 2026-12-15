"use client";
import { useState } from "react";
import { api } from "@/lib/api";

export type CvProfile = { resume_filename: string; data: any } | null;

// Shows the CV in use, or asks for one. Everything is scored against it.
export default function CvBar({ profile, onChange }: { profile: CvProfile; onChange: (p: CvProfile) => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be picked again after an error
    if (!file) return;
    setUploading(true); setError("");
    try { onChange(await api.uploadCV(file)); }
    catch (err) { setError((err as Error).message); }
    finally { setUploading(false); }
  }

  return (
    <div>
      {profile && (
        <p className="mb-4">
          <span className="font-semibold">{profile.resume_filename}</span>
          {profile.data?.headline && <span className="block text-muted">{profile.data.headline}</span>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className={`btn relative cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand ${profile ? "btn-quiet btn-sm" : "btn-primary"}`}>
          {uploading ? "Reading your CV…" : profile ? "Replace CV" : "Upload CV"}
          <input type="file" accept=".pdf,.docx,.doc,.txt,.md" onChange={onUpload} disabled={uploading} className="sr-only" />
        </label>
        {!profile && <span className="text-sm text-muted">PDF, Word or text file</span>}
      </div>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </div>
  );
}
