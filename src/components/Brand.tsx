import Link from "next/link";
import { Sprout } from "lucide-react";

export function Brand({ light = false, href = "/" }: { light?: boolean; href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 font-black tracking-tight text-xl">
      <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${light ? "bg-white text-[var(--forest)]" : "bg-[var(--forest)] text-white"}`}>
        <Sprout className="h-6 w-6" />
      </span>
      <span className={light ? "text-white" : "text-[var(--forest)]"}>BHOOMI</span>
    </Link>
  );
}
