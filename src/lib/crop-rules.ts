export interface CropRule {
  crop: string;
  stage: string;
  minMoisture: number;
  maxMoisture: number;
  minTemperature: number;
  maxTemperature: number;
  minHumidity: number;
  maxHumidity: number;
  note: string;
}

export const CROP_RULES: CropRule[] = [
  {
    crop: "rice",
    stage: "newly",
    minMoisture: 70,
    maxMoisture: 100,
    minTemperature: 20,
    maxTemperature: 35,
    minHumidity: 70,
    maxHumidity: 90,
    note: "Keep soil flooded for the first 2 weeks after planting.",
  },
  {
    crop: "rice",
    stage: "growing",
    minMoisture: 50,
    maxMoisture: 80,
    minTemperature: 20,
    maxTemperature: 35,
    minHumidity: 60,
    maxHumidity: 85,
    note: "Maintain 5-10 cm water depth during growing stage.",
  },
  {
    crop: "coconut",
    stage: "newly",
    minMoisture: 40,
    maxMoisture: 70,
    minTemperature: 25,
    maxTemperature: 35,
    minHumidity: 60,
    maxHumidity: 85,
    note: "Water newly planted coconut seedlings weekly.",
  },
  {
    crop: "coconut",
    stage: "growing",
    minMoisture: 40,
    maxMoisture: 70,
    minTemperature: 25,
    maxTemperature: 35,
    minHumidity: 50,
    maxHumidity: 80,
    note: "Water every 4-7 days depending on rainfall.",
  },
  {
    crop: "banana",
    stage: "newly",
    minMoisture: 50,
    maxMoisture: 80,
    minTemperature: 20,
    maxTemperature: 30,
    minHumidity: 60,
    maxHumidity: 80,
    note: "Water banana suckers every 2-3 days.",
  },
  {
    crop: "banana",
    stage: "growing",
    minMoisture: 50,
    maxMoisture: 80,
    minTemperature: 20,
    maxTemperature: 30,
    minHumidity: 50,
    maxHumidity: 75,
    note: "Maintain consistent moisture for healthy growth.",
  },
];

export function checkCropConditions({
  crop,
  stage,
  moisture,
  temperature,
  humidity,
}: {
  crop: string;
  stage: string;
  moisture: number | null;
  temperature: number | null;
  humidity: number | null;
}): { ok: boolean; message: string } {
  const rule = CROP_RULES.find((r) => r.crop === crop && r.stage === stage);
  if (!rule) {
    return { ok: true, message: "No specific rules defined for this crop and stage." };
  }
  const issues: string[] = [];
  if (moisture !== null && (moisture < rule.minMoisture || moisture > rule.maxMoisture)) {
    issues.push(`moisture ${moisture}% outside ${rule.minMoisture}-${rule.maxMoisture}%`);
  }
  if (temperature !== null && (temperature < rule.minTemperature || temperature > rule.maxTemperature)) {
    issues.push(`temperature ${temperature}°C outside ${rule.minTemperature}-${rule.maxTemperature}°C`);
  }
  if (humidity !== null && (humidity < rule.minHumidity || humidity > rule.maxHumidity)) {
    issues.push(`humidity ${humidity}% outside ${rule.minHumidity}-${rule.maxHumidity}%`);
  }
  if (issues.length > 0) {
    return { ok: false, message: `Conditions need attention: ${issues.join(", ")}. ${rule.note}` };
  }
  return { ok: true, message: `Conditions are within range for ${crop} at ${stage} stage. ${rule.note}` };
}
