"use client";
import React from "react";

export interface FarmFormProps {
  onSubmit: (data: Record<string, string>) => void;
  initial?: Partial<Record<string, string>>;
  className?: string;
}

export function FarmForm({ onSubmit, initial = {}, className = "" }: FarmFormProps) {
  const fields = [
    { label: "Farm Name", key: "farmName", placeholder: "e.g. Green Valley Farm" },
    { label: "Farm Location", key: "farmLocation", placeholder: "e.g. Munnar, Kerala" },
    { label: "Village", key: "village", placeholder: "e.g. Kozhikode" },
    { label: "District", key: "district", placeholder: "e.g. Kozhikode" },
    { label: "Farm Area", key: "farmArea", type: "number", placeholder: "e.g. 5" },
    { label: "Soil Type", key: "soilType", placeholder: "e.g. Loamy" },
    { label: "Crop Name", key: "cropName", placeholder: "e.g. Rice" },
    { label: "Planting Date", key: "plantingDate", type: "date" },
    { label: "Growth Stage", key: "growthStage", placeholder: "e.g. Growing" },
  ];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const data: Record<string, string> = {};
        fields.forEach((f) => {
          data[f.key] = formData.get(f.key)?.toString() ?? initial[f.key] ?? "";
        });
        onSubmit(data);
      }}
      className={`space-y-4 ${className}`}
    >
      {fields.map((f) => (
        <div key={f.key}>
          <label className="block text-sm font-bold text-[#14261a] mb-1">{f.label}</label>
          <input
            name={f.key}
            type={f.type ?? "text"}
            defaultValue={initial[f.key] ?? ""}
            placeholder={f.placeholder}
            className="w-full min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-[#14261a] focus:border-[#3d8b40] focus:outline-none"
          />
        </div>
      ))}
      <Button type="submit" variant="primary" className="w-full">
        Save Farm
      </Button>
    </form>
  );
}

import { Button } from "../ui/Button";
