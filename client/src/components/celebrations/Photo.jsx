import { useEffect, useState } from "react";

import { celebrationsApi } from "./celebrationUtils";
import { initials, tintFor } from "./celebrationFormat";

// A person's round profile photo, through GET /celebrations/photo/:id (the
// server decides who may see it; no file path ever reaches the page).
// Initials on a tint when there is none or it fails. alt: the name.
// One request per person per page load, shared by every Photo.
const cache = new Map(); // employeeId -> Promise<object URL | null>
const load = (id) => {
  if (!cache.has(id)) {
    cache.set(
      id,
      celebrationsApi
        .photo(id)
        .then((blob) => (blob && blob.size && /^image\//.test(blob.type) ? URL.createObjectURL(blob) : null))
        .catch(() => null)
    );
  }
  return cache.get(id);
};

export default function Photo({ employee, size = 36, ring = false, className = "" }) {
  const id = employee?._id;
  const name = employee?.name || "";
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    if (id && employee?.hasPhoto) load(id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [id, employee?.hasPhoto]);

  const style = { width: size, height: size };
  const ringClass = ring ? "ring-4 ring-white" : "";
  if (url && !failed) {
    return <img src={url} alt={name} style={style} onError={() => setFailed(true)} className={`shrink-0 rounded-full bg-surface-subtle object-cover ${ringClass} ${className}`} />;
  }
  return (
    <span
      role="img"
      aria-label={name}
      style={{ ...style, background: tintFor(name), fontSize: Math.max(11, Math.round(size * 0.36)) }}
      className={`grid shrink-0 place-items-center rounded-full font-semibold text-ink ${ringClass} ${className}`}
    >
      {initials(name)}
    </span>
  );
}
