"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function IrrigationScheduleRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/irrigation-prediction"); }, [router]);
  return null;
}
