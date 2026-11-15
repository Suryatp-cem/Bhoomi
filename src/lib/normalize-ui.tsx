"use client";
import React from "react";

export interface AlertsProps {
  readings: Array<{ status: string; value: number | null }>;
}

export function Alerts({ readings }: AlertsProps) {
  const alerts = readings.filter((r) => r.status !== "valid");
  if (alerts.length === 0) return null;
  return (
    <div className="rounded-xl bg-[#b42318]/10 p-3 border border-[#b42318]/30">
      <p className="text-sm font-semibold text-[#b42318]">
        {alerts.length} reading(s) need attention
      </p>
    </div>
  );
}

export interface AdvisoryProps {
  moisture: number | null;
}

export function Advisory({ moisture }: AdvisoryProps) {
  if (moisture === null) {
    return <p className="text-sm text-[#14261a]/60">No soil moisture data available.</p>;
  }
  if (moisture < 30) {
    return (
      <p className="text-sm font-semibold text-[#8b5a2b]">
        💧 Soil moisture low — consider irrigation.
      </p>
    );
  }
  if (moisture > 70) {
    return (
      <p className="text-sm font-semibold text-[#b42318]">
        ⚠️ Soil moisture high — reduce irrigation.
      </p>
    );
  }
  return <p className="text-sm text-[#3d8b40]">✅ Soil moisture is adequate.</p>;
}

export interface CropRulesProps {
  crop: string;
  stage: string;
}

export function CropRules({ crop, stage }: CropRulesProps) {
  const rules: Record<string, Record<string, string>> = {
    rice: { newly: "Keep soil flooded for first 2 weeks", growing: "Maintain 5-10cm water depth" },
    coconut: { newly: "Water weekly", growing: "Water every 4-7 days" },
    banana: { newly: "Water every 2-3 days", growing: "Maintain consistent moisture" },
  };
  const rule = rules[crop]?.[stage];
  return rule ? (
    <p className="text-sm text-[#14261a]/70">{rule}</p>
  ) : null;
}
