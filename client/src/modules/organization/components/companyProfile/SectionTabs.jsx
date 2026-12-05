import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import SectionStatusIcon from "./SectionStatusIcon";
import { COMPANY_SECTIONS, companySectionPath } from "../../config/companySections";

// Horizontal section tabs under the profile header: short labels (the full
// name is the section heading and the tooltip), full width, sticky just
// below the app's own sticky header (measured, as its height depends on
// the announcement bar). On narrow screens the bar scrolls sideways; a
// fade and a chevron at the right edge show there is more.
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

// sticky: false when a parent sticks the tabs together with other content.
// className: outer spacing (default: bleed to the page edges).
export default function SectionTabs({
  companyId,
  activeKey,
  statuses = {},
  onNavigate,
  sticky = true,
  className = "-mx-4 mb-4 md:-mx-6",
}) {
  const top = useAppHeaderHeight();
  const listRef = useRef(null);
  const [moreRight, setMoreRight] = useState(false);

  const measure = useCallback(() => {
    const list = listRef.current;
    if (list) setMoreRight(list.scrollLeft + list.clientWidth < list.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return undefined;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [measure]);

  // Keep the active tab in view when the bar is scrolled sideways.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector('[aria-current="page"]');
    if (!list || !active) return;
    const left = active.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + active.offsetWidth > list.scrollLeft + list.clientWidth - 48) {
      list.scrollTo({ left: Math.max(0, left - 24) });
    }
  }, [activeKey]);

  return (
    <nav
      aria-label="Company profile sections"
      style={sticky ? { top } : undefined}
      className={`${sticky ? "sticky z-[9]" : ""} border-b border-slate-200 bg-white ${className}`}
    >
      <div className="relative mx-auto max-w-[1360px]">
        <ol ref={listRef} onScroll={measure} className="flex overflow-x-auto px-4 [scrollbar-width:none] md:px-6">
          {COMPANY_SECTIONS.map((section) => {
            const active = section.key === activeKey;
            const to = companySectionPath(companyId, section.key);

            return (
              <li key={section.key} className="shrink-0">
                <Link
                  to={to}
                  title={section.title}
                  aria-current={active ? "page" : undefined}
                  onClick={(event) => onNavigate(event, to)}
                  className={`flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm transition focus:outline-none focus-visible:bg-indigo-50 ${
                    active
                      ? "border-indigo-600 font-semibold text-indigo-700"
                      : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                  }`}
                >
                  <SectionStatusIcon status={statuses[section.key]?.status} size={15} />
                  {section.tab}
                </Link>
              </li>
            );
          })}
        </ol>

        {moreRight && (
          // Mouse affordance only: keyboard users reach every tab with Tab.
          <div className="pointer-events-none absolute inset-y-0 right-0 flex w-16 items-center justify-end bg-gradient-to-l from-white via-white/90 to-transparent pr-1">
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => listRef.current?.scrollBy({ left: 240, behavior: "smooth" })}
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
