import { useEffect, useState } from "react";

// Height of the app's sticky top bar (Layout, [data-app-header]); its
// height depends on the announcement bar, so it is measured. Lets page
// content stick right below it.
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
