import { useEffect, useState } from "react";

// Offset for page content that sticks to the top: the height of an app bar
// marked [data-app-header] that overlays the scrolling area. Since the UI
// redesign shell (Layout.jsx) the strip, top bar and tabs sit outside the
// scrolling <main>, so nothing carries the marker and the offset is 0:
// sticky content sticks to the top of the content area.
export default function useAppHeaderHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const header = document.querySelector("[data-app-header]");
    if (!header) return undefined;
    const update = () => setHeight(header.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return height;
}
