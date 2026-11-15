export function irrigationAdvisory({
  moisture,
}: {
  moisture: number | null;
}): string {
  if (moisture === null) {
    return "No soil moisture data available. Add sensor readings to receive irrigation advice.";
  }
  if (moisture < 30) {
    return `Soil moisture (${moisture}%) is low — consider irrigating soon.`;
  }
  if (moisture > 70) {
    return `Soil moisture (${moisture}%) is high — delay irrigation and check drainage.`;
  }
  return `Soil moisture (${moisture}%) is adequate — monitor regularly.`;
}

export function wateringSchedule({
  moisture,
}: {
  moisture: number | null;
}): string {
  if (moisture === null) return "Add sensor data to generate a watering schedule.";
  if (moisture < 30) return "Water immediately. Recheck in 24 hours.";
  if (moisture < 50) return "Water within 1-2 days depending on weather.";
  return "No irrigation needed today. Check again tomorrow.";
}
