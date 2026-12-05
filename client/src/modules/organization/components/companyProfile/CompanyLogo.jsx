const initialsOf = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase() || "?";

// Logo tile with an initials fallback. size: xs 32px, sm 36px, md 56px.
export default function CompanyLogo({ name, logo, size = "md" }) {
  const box = { xs: "h-8 w-8 rounded-lg text-[11px]", sm: "h-9 w-9 text-xs" }[size] || "h-14 w-14 text-lg";

  if (logo) {
    return (
      <img
        src={logo}
        alt=""
        className={`${box} shrink-0 rounded-xl border border-slate-200 bg-white object-contain`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${box} flex shrink-0 items-center justify-center rounded-xl bg-indigo-50 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-100`}
    >
      {initialsOf(name)}
    </span>
  );
}
