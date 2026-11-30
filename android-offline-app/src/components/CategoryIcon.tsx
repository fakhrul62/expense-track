"use client";

export default function CategoryIcon({ icon, className = "w-6 h-6" }: { icon?: string; className?: string }) {
  const value = icon || "🏷️";
  if (value.startsWith("data:image/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={value} alt="" className={`${className} object-cover rounded-sm shrink-0`} />;
  }
  return <span aria-hidden="true">{value}</span>;
}
