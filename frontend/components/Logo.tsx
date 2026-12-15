export default function Logo({ className = "text-lg" }: { className?: string }) {
  return <span className={`select-none font-bold tracking-tight ${className}`}>JobHunt</span>;
}
