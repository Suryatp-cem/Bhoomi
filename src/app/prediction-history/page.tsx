"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
export default function PredRedirect(){ const r=useRouter(); useEffect(()=>{r.replace('/dataset-management');},[r]); return null; }
