import { useEffect, useState } from "react";

import api from "../../../api";

// Object URL for a stored company document (e.g. the logo). The file
// endpoint needs the auth header, so <img src> cannot point at it directly.
export default function useCompanyDocumentUrl(companyId, documentId) {
  const [loaded, setLoaded] = useState({ id: null, url: null });

  useEffect(() => {
    if (!companyId || !documentId) return undefined;

    let cancelled = false;
    let url = null;

    api
      .get(`/organization/companies/${companyId}/documents/${documentId}/file`, { responseType: "blob" })
      .then((response) => {
        if (cancelled) return;
        url = URL.createObjectURL(response.data);
        setLoaded({ id: documentId, url });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ id: documentId, url: null });
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [companyId, documentId]);

  return loaded.id === documentId ? loaded.url : null;
}
