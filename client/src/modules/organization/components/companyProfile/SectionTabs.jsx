import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import SectionStatusIcon from "./SectionStatusIcon";
import { COMPANY_SECTIONS, companySectionPath } from "../../config/companySections";

// Horizontal section tabs under the profile header. Full width, sticky
// just below the app's own sticky header (measured, as its height depends
// on the announcement bar), and scrolls sideways on narrow screens.
// Tabs are links (each section has its own URL), so the active one is
// marked with aria-current="page".

const useAppHeaderHeight = () => {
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
};

export default function SectionTabs({ companyId, activeKey, statuses = {}, onNavigate }) {
  const top = useAppHeaderHeight();
  const listRef = useRef(null);

  // Keep the active tab in view when the bar is scrolled sideways.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector('[aria-current="page"]');
    if (!list || !active) return;
    const left = active.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + active.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollTo({ left: Math.max(0, left - 24) });
    }
  }, [activeKey]);

  return (
    <nav
      aria-label="Company profile sections"
      style={{ top }}
      className="sticky z-[9] -mx-4 mb-4 border-b border-slate-200 bg-white md:-mx-6"
    >
      <ol ref={listRef} className="mx-auto flex max-w-[1360px] overflow-x-auto px-4 [scrollbar-width:thin] md:px-6">
        {COMPANY_SECTIONS.map((section) => {
          const active = section.key === activeKey;
          const to = companySectionPath(companyId, section.key);

          return (
            <li key={section.key} className="shrink-0">
              <Link
                to={to}
                aria-current={active ? "page" : undefined}
                onClick={(event) => onNavigate(event, to)}
                className={`flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm transition focus:outline-none focus-visible:bg-indigo-50 ${
                  active
                    ? "border-indigo-600 font-semibold text-indigo-700"
                    : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                <SectionStatusIcon status={statuses[section.key]?.status} size={15} />
                {section.title}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
