export type Lang = "ml" | "en" | "hi";

export interface Farmer {
  name: string;
  mobile: string;
  village: string;
  district: string;
  state: string;
  preferredLanguage: Lang;
}

export interface Farm {
  farmName: string;
  farmLocation: string;
  village: string;
  district: string;
  farmArea: string;
  areaUnit: "acres" | "hectares";
  soilType: string;
  cropName: string;
  plantingDate: string;
  growthStage: string;
}

export interface Sensor {
  id: string;
  sensorName: string;
  sensorId: string;
  sensorType: string;
  associatedFarm: string;
  sensorLocation: string;
  installationDate: string;
  status: "active" | "inactive";
}

export interface DemoSession {
  loggedIn: boolean;
  farmerName: string;
  mobile: string;
  at: number;
}
