"use client";

export default function CategoryIcon({ icon, className = "w-6 h-6" }: { icon?: string; className?: string }) {
  const value = icon || "🏷️";
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={value} alt="" className={`${className} object-cover rounded-sm shrink-0`} />;
  }
  return <span aria-hidden="true">{value}</span>;
}
