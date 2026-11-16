"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
export default function MlRedirect(){ const r=useRouter(); useEffect(()=>{r.replace('/dataset-management');},[r]); return null; }
